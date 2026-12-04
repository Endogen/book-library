"""Import layering (docs/ARCHITECTURE.md): REST and MCP are two transports over the same services.

``api/`` and ``mcp/`` never import each other (``create_app`` composes them), and the layers
below them (services, exporting, providers, schemas) know nothing about HTTP frameworks or
either transport. Checked statically, so a stray import fails here before it becomes a cycle.
"""

import ast
from pathlib import Path

import pytest

PACKAGE = Path(__file__).resolve().parent.parent / "src" / "booklib"
HTTP_FRAMEWORKS = ("fastapi", "starlette")
FORBIDDEN = {
    "api": ("booklib.mcp",),
    "mcp": ("booklib.api",),
    "services": ("booklib.api", "booklib.mcp", *HTTP_FRAMEWORKS),
    "exporting": ("booklib.api", "booklib.mcp", *HTTP_FRAMEWORKS),
    "providers": ("booklib.api", "booklib.mcp", *HTTP_FRAMEWORKS),
    "schemas": ("booklib.api", "booklib.mcp", *HTTP_FRAMEWORKS),
}


def _imports(path: Path) -> list[tuple[int, str]]:
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    found: list[tuple[int, str]] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            found.extend((node.lineno, alias.name) for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            found.append((node.lineno, node.module))
    return found


def _hits(module: str, prefixes: tuple[str, ...]) -> bool:
    return any(module == prefix or module.startswith(prefix + ".") for prefix in prefixes)


@pytest.mark.parametrize("layer", sorted(FORBIDDEN))
def test_layer_does_not_import_what_sits_beside_or_above_it(layer: str) -> None:
    root = PACKAGE / layer
    violations = [
        f"{path.relative_to(PACKAGE)}:{line} imports {module}"
        for path in sorted(root.rglob("*.py"))
        for line, module in _imports(path)
        if _hits(module, FORBIDDEN[layer])
    ]
    assert not violations, "\n".join(violations)


def test_the_check_sees_the_packages_it_guards() -> None:
    """Guard against a vacuous pass after a rename: every layer has modules to inspect."""
    assert all(any((PACKAGE / layer).rglob("*.py")) for layer in FORBIDDEN)
