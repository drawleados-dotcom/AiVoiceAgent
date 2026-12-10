from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.common import ORMModel

TaskStatus = Literal["backlog", "todo", "in_progress", "on_hold", "completed", "cancelled"]
Priority = Literal["low", "medium", "high", "critical"]
ProjectStatus = Literal["planning", "active", "on_hold", "completed", "cancelled"]


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=10_000)
    status: ProjectStatus = "planning"
    start_date: date | None = None
    end_date: date | None = None
    owner_id: int | None = None

    @model_validator(mode="after")
    def _dates(self) -> "ProjectIn":
        if self.start_date and self.end_date and self.end_date < self.start_date:
            raise ValueError("End date must be on or after the start date.")
        return self


class ProjectOut(ORMModel):
    id: int
    name: str
    description: str
    status: str
    start_date: date | None
    end_date: date | None
    owner_id: int | None
    created_at: datetime
    updated_at: datetime
    task_count: int = 0
    completed_count: int = 0
    progress: int = 0


class SubtaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    is_done: bool = False


class SubtaskOut(ORMModel):
    id: int
    task_id: int
    title: str
    is_done: bool
    position: int


class TaskBase(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    description: str = Field(default="", max_length=20_000)
    project_id: int | None = None
    assignee_id: int | None = None
    priority: Priority = "medium"
    status: TaskStatus = "todo"
    start_date: date | None = None
    due_date: date | None = None
    notes: str = Field(default="", max_length=20_000)

    @model_validator(mode="after")
    def _dates(self) -> "TaskBase":
        if self.start_date and self.due_date and self.due_date < self.start_date:
            raise ValueError("Due date must be on or after the start date.")
        return self


class TaskCreate(TaskBase):
    subtasks: list[SubtaskIn] = Field(default_factory=list, max_length=100)


class TaskUpdate(BaseModel):
    """Partial update: only provided fields change."""

    title: str | None = Field(default=None, min_length=1, max_length=240)
    description: str | None = Field(default=None, max_length=20_000)
    project_id: int | None = None
    assignee_id: int | None = None
    priority: Priority | None = None
    status: TaskStatus | None = None
    start_date: date | None = None
    due_date: date | None = None
    notes: str | None = Field(default=None, max_length=20_000)
    position: int | None = None


class TaskOut(ORMModel):
    id: int
    code: str = ""
    title: str
    description: str
    project_id: int | None
    assignee_id: int | None
    priority: str
    status: str
    start_date: date | None
    due_date: date | None
    completed_at: datetime | None
    notes: str
    position: int
    created_at: datetime
    updated_at: datetime
    subtasks: list[SubtaskOut] = []
