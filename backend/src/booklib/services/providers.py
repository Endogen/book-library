"""Provider settings: stored in ``provider_settings``, merged with the in-code registry.

Public helpers for other layers (lookup / live price / MCP):
``enabled_providers``, ``default_provider_key``, ``get_runtime_config`` (includes secrets;
never expose its result through the API).
"""

from dataclasses import dataclass
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import NotFoundError, ValidationFailed
from booklib.models import ProviderSetting
from booklib.providers.base import Capability, Provider
from booklib.providers.registry import ProviderRegistry
from booklib.schemas.providers import ConfigFieldOut, ProviderOut, ProviderUpdate


@dataclass(frozen=True)
class ProviderState:
    provider: Provider
    enabled: bool
    is_default: bool
    priority: int
    config: dict[str, Any]

    @property
    def configured(self) -> bool:
        required = [f.field for f in self.provider.config_schema if f.required]
        return all(self.config.get(name) for name in required)

    @property
    def active(self) -> bool:
        return self.enabled and self.configured


def _initial_state(provider: Provider) -> ProviderState:
    needs_setup = any(f.required for f in provider.config_schema)
    return ProviderState(provider, not needs_setup, False, provider.default_priority, {})


def _from_row(provider: Provider, row: ProviderSetting) -> ProviderState:
    return ProviderState(provider, row.enabled, row.is_default, row.priority, dict(row.config))


def _with_implicit_default(states: list[ProviderState]) -> list[ProviderState]:
    """Until one is chosen explicitly, the first active provider acts as the default."""
    if any(s.is_default for s in states):
        return states
    first_active = next((s for s in states if s.active), None)
    return [
        ProviderState(s.provider, s.enabled, s is first_active, s.priority, s.config)
        for s in states
    ]


async def load_states(session: AsyncSession, registry: ProviderRegistry) -> list[ProviderState]:
    """Effective state of every registered provider, ordered by (priority, registration)."""
    rows = {row.key: row for row in await session.scalars(select(ProviderSetting))}
    states = [
        _from_row(p, rows[p.key]) if p.key in rows else _initial_state(p) for p in registry.all()
    ]
    ordered = sorted(states, key=lambda s: s.priority)  # stable: keeps registration order
    return _with_implicit_default(ordered)


def _view(state: ProviderState) -> ProviderOut:
    schema = state.provider.config_schema
    secrets = {f.field: bool(state.config.get(f.field)) for f in schema if f.secret}
    public = {
        f.field: str(state.config[f.field])
        for f in schema
        if not f.secret and f.field in state.config
    }
    return ProviderOut(
        key=state.provider.key,
        name=state.provider.name,
        enabled=state.enabled,
        is_default=state.is_default,
        priority=state.priority,
        configured=state.configured,
        capabilities=sorted(state.provider.capabilities, key=list(Capability).index),
        config_schema=[ConfigFieldOut(**vars(f)) for f in schema],
        has_secrets=secrets,
        config=public,
    )


async def list_providers(session: AsyncSession, registry: ProviderRegistry) -> list[ProviderOut]:
    return [_view(state) for state in await load_states(session, registry)]


def _merge_config(state: ProviderState, changes: dict[str, str | None] | None) -> dict[str, Any]:
    merged = dict(state.config)
    valid = [f.field for f in state.provider.config_schema]
    for name, value in (changes or {}).items():
        if name not in valid:
            raise ValidationFailed(
                f"Unknown config field '{name}' for provider '{state.provider.key}'. "
                f"Valid fields: {', '.join(valid) or '(none)'}",
                code="unknown_config_field",
            )
        cleaned = value.strip() if value else None
        if cleaned:
            merged[name] = cleaned
        else:
            merged.pop(name, None)
    return merged


def _resolve_flags(state: ProviderState, changes: ProviderUpdate) -> tuple[bool, bool]:
    """Return the new (enabled, is_default), enforcing the single-default invariants."""
    wants_default = changes.is_default is True
    requested = state.enabled if changes.enabled is None else changes.enabled
    enabled = True if wants_default else requested
    drops_default = changes.is_default is False or not enabled
    if state.is_default and not wants_default and drops_default:
        raise ValidationFailed(
            "This is the default provider: make another provider the default first",
            code="default_required",
        )
    return enabled, wants_default or (state.is_default and changes.is_default is None)


def _require_configured(state: ProviderState, config: dict[str, Any], enabled: bool) -> None:
    candidate = ProviderState(state.provider, enabled, False, state.priority, config)
    if enabled and not candidate.configured:
        raise ValidationFailed(
            f"Provider '{state.provider.key}' needs its required settings before it can be enabled",
            code="provider_not_configured",
        )


async def _persist(session: AsyncSession, new: ProviderState) -> None:
    if new.is_default:  # the partial unique index allows one default: demote the others first
        await session.execute(
            update(ProviderSetting)
            .where(ProviderSetting.key != new.provider.key, ProviderSetting.is_default)
            .values(is_default=False)
        )
    values = {
        "enabled": new.enabled,
        "is_default": new.is_default,
        "priority": new.priority,
        "config": new.config,
    }
    statement = insert(ProviderSetting).values(key=new.provider.key, **values)
    await session.execute(statement.on_conflict_do_update(index_elements=["key"], set_=values))
    await session.commit()


async def update_provider(
    session: AsyncSession, registry: ProviderRegistry, key: str, changes: ProviderUpdate
) -> ProviderOut:
    states = {s.provider.key: s for s in await load_states(session, registry)}
    state = states.get(key)
    if state is None:
        raise NotFoundError(f"Unknown provider '{key}'", code="provider_not_found")
    config = _merge_config(state, changes.config)
    enabled, is_default = _resolve_flags(state, changes)
    _require_configured(state, config, enabled)
    priority = state.priority if changes.priority is None else changes.priority
    new = ProviderState(state.provider, enabled, is_default, priority, config)
    await _persist(session, new)
    return _view(new)


async def enabled_providers(
    session: AsyncSession, registry: ProviderRegistry
) -> list[ProviderState]:
    """Active (enabled + configured) providers: the default first, then by priority."""
    active = [s for s in await load_states(session, registry) if s.active]
    return sorted(active, key=lambda s: not s.is_default)


async def default_provider_key(session: AsyncSession, registry: ProviderRegistry) -> str | None:
    default = next((s for s in await load_states(session, registry) if s.is_default), None)
    return default.provider.key if default else None


async def get_runtime_config(
    session: AsyncSession, registry: ProviderRegistry, key: str
) -> dict[str, Any]:
    """Full config including secrets, for provider implementations only."""
    for state in await load_states(session, registry):
        if state.provider.key == key:
            return dict(state.config)
    raise NotFoundError(f"Unknown provider '{key}'", code="provider_not_found")
