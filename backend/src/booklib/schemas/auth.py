from pydantic import BaseModel, ConfigDict, Field

from booklib.services.auth import MIN_PASSWORD_LENGTH

_PASSWORD = Field(min_length=MIN_PASSWORD_LENGTH, max_length=256)


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    password: str = Field(min_length=1, max_length=256)


class SetupRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    password: str = _PASSWORD


class ChangePasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = _PASSWORD


class AuthStatus(BaseModel):
    authenticated: bool


class MeResponse(AuthStatus):
    setup_required: bool = False
