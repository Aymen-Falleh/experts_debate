from pathlib import Path

import yaml
from pydantic import BaseModel

ROLES_DIR = Path(__file__).parent / "roles"


class SkillSpec(BaseModel):
    id: str
    name: str
    description: str
    tags: list[str]


class Role(BaseModel):
    id: str
    display_name: str
    focus: str
    research: str  # kinds of facts to look up on the web
    skill: SkillSpec


def load_role(role_id: str) -> Role:
    path = ROLES_DIR / f"{role_id}.yaml"
    if not path.is_file():
        raise ValueError(f"Unknown role {role_id!r}; available: {available_roles()}")
    return Role.model_validate(yaml.safe_load(path.read_text()))


def available_roles() -> list[str]:
    return sorted(p.stem for p in ROLES_DIR.glob("*.yaml"))
