from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill

from agent.roles import Role


def build_agent_card(role: Role, public_url: str) -> AgentCard:
    """The Agent Card is what the moderator discovers live; skills here drive agent selection."""
    return AgentCard(
        name=f"{role.display_name} Expert",
        description=f"{role.display_name} specialist on the experts_debate panel.",
        version="0.1.0",
        supported_interfaces=[
            AgentInterface(url=public_url, protocol_binding="JSONRPC", protocol_version="1.0")
        ],
        capabilities=AgentCapabilities(streaming=False),
        default_input_modes=["application/json"],
        default_output_modes=["application/json"],
        skills=[
            AgentSkill(
                id=role.skill.id,
                name=role.skill.name,
                description=role.skill.description,
                tags=role.skill.tags,
            )
        ],
    )
