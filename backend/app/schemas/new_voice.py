from typing import Literal, Annotated
from pydantic import BaseModel, ConfigDict, Field, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Function(StrictModel):
    name: str = Field(pattern=r"^[a-z][a-z0-9_]{0,59}$")
    description: str = Field(default="", max_length=1000)
    enabled: bool = True
    operation: Literal["system_status", "customer_lookup", "appointment_lookup", "customer_update", "appointment_create"] = "system_status"
    parameters: dict[str, str] = Field(default_factory=dict, max_length=20)
    require_approval: Literal[True] = True


class Knowledge(StrictModel):
    business_information: str = Field(default="", max_length=20000)
    instructions: str = Field(default="", max_length=5000)
    memory_enabled: bool = False


class Speech(StrictModel):
    provider: Literal["gemini"] = "gemini"
    tone: str = Field(default="Friendly and professional", max_length=300)
    response_behaviour: str = Field(default="Keep responses concise; ask one question at a time.", max_length=1000)
    interruptions: Literal[True] = True


class Transcription(StrictModel):
    input: bool = True
    output: bool = True


class Calls(StrictModel):
    max_duration_seconds: int = Field(default=600, ge=30, le=3600)
    silence_timeout_seconds: int = Field(default=60, ge=10, le=300)
    estimated_cost_per_minute: float | None = Field(default=None, ge=0, le=1000)
    currency: str = Field(default="USD", pattern=r"^[A-Z]{3}$")


class Security(StrictModel):
    fallback_provider: Literal["", "gemini", "openai", "local"] = ""
    redact_sensitive_data: bool = True


class Extraction(StrictModel):
    enabled: bool = True
    fields: list[Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{0,59}$")]] = Field(default_factory=lambda: ["customer_name", "contact_number", "call_purpose", "customer_requirements", "appointment_details", "call_outcome", "summary"], min_length=1, max_length=30)


class Memory(StrictModel):
    retention_days: int = Field(default=30, ge=1, le=365)
    save_summary: Literal[False] = False


class AgentConfig(StrictModel):
    name: str = Field(default="New agent", min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    provider: Literal["gemini", "openai", "local"] = "gemini"
    model: str = Field(default="", max_length=120)
    instructions: str = Field(default="", max_length=20000)
    greeting: str = Field(default="Hello! How can I help you?", max_length=2000)
    language: Literal["en", "ta", "auto"] = "en"
    voice: str = Field(default="Kore", pattern=r"^[A-Za-z]{1,40}$")
    active: bool = False
    functions: list[Function] = Field(default_factory=list, max_length=30)
    knowledge: Knowledge = Field(default_factory=Knowledge)
    speech: Speech = Field(default_factory=Speech)
    transcription: Transcription = Field(default_factory=Transcription)
    calls: Calls = Field(default_factory=Calls)
    security: Security = Field(default_factory=Security)
    extraction: Extraction = Field(default_factory=Extraction)
    memory: Memory = Field(default_factory=Memory)

    @model_validator(mode="after")
    def validate_functions(self):
        names = [f.name for f in self.functions]
        if len(names) != len(set(names)):
            raise ValueError("Function names must be unique.")
        if len(self.model_dump_json()) > 100000:
            raise ValueError("Agent configuration exceeds 100 KB.")
        return self


class Message(StrictModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=12000)


class ChatTest(StrictModel):
    messages: list[Message] = Field(min_length=1, max_length=50)
    variables: dict[str, str] = Field(default_factory=dict, max_length=30)
    mocks: dict[str, dict] = Field(default_factory=dict, max_length=30)
    customer_key: str = Field(default="", max_length=120)

    @model_validator(mode="after")
    def bounded_payload(self):
        if len(self.model_dump_json()) > 150000:
            raise ValueError("Test payload exceeds 150 KB. Reset the conversation or reduce mocks.")
        return self


class Scenario(StrictModel):
    name: str = Field(min_length=1, max_length=120)
    prompt: str = Field(min_length=1, max_length=5000)
    expected_contains: str = Field(min_length=1, max_length=1000)


class Simulation(StrictModel):
    scenarios: list[Scenario] = Field(min_length=1, max_length=10)
    variables: dict[str, str] = Field(default_factory=dict, max_length=30)
    mocks: dict[str, dict] = Field(default_factory=dict, max_length=30)

    @model_validator(mode="after")
    def bounded_payload(self):
        if len(self.model_dump_json()) > 150000:
            raise ValueError("Simulation payload exceeds 150 KB.")
        return self


class MemoryInput(StrictModel):
    customer_key: str = Field(min_length=1, max_length=120)
    content: str = Field(min_length=1, max_length=5000)
    approved: Literal[True]
