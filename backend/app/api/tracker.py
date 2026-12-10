from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.auth.deps import require_permission
from app.auth.permissions import TRACKER_MANAGE
from app.core.errors import AppError, not_found
from app.database.base import utcnow
from app.database.session import get_db
from app.models.system import ActivityLog
from app.models.tracker import Project, Subtask, Task
from app.models.user import User
from app.schemas.tracker import ProjectIn, ProjectOut, SubtaskIn, SubtaskOut, TaskCreate, TaskOut, TaskUpdate
from app.schemas.whatsapp import ActivityOut
from app.services.activity import log_activity, notify

router = APIRouter(tags=["tracker"])
Manage = Depends(require_permission(TRACKER_MANAGE))

STATUS_LABEL = {
    "backlog": "Backlog",
    "todo": "To Do",
    "in_progress": "In Progress",
    "on_hold": "On Hold",
    "completed": "Completed",
    "cancelled": "Cancelled",
}


def task_code(task_id: int) -> str:
    return f"T-{task_id:04d}"


def _task_out(t: Task) -> TaskOut:
    out = TaskOut.model_validate(t)
    out.code = task_code(t.id)
    return out


def _project_stats(db: Session, project_ids: list[int] | None = None) -> dict[int, tuple[int, int]]:
    q = select(
        Task.project_id,
        func.count(Task.id).filter(Task.status != "cancelled"),
        func.sum(case((Task.status == "completed", 1), else_=0)),
    ).where(Task.project_id.is_not(None))
    if project_ids is not None:
        q = q.where(Task.project_id.in_(project_ids))
    return {pid: (int(total or 0), int(done or 0)) for pid, total, done in db.execute(q.group_by(Task.project_id))}


def _project_out(p: Project, stats: dict[int, tuple[int, int]]) -> ProjectOut:
    total, done = stats.get(p.id, (0, 0))
    out = ProjectOut.model_validate(p)
    out.task_count = total
    out.completed_count = done
    out.progress = round(done * 100 / total) if total else 0
    return out


def _check_user(db: Session, user_id: int | None) -> None:
    if user_id is not None and db.get(User, user_id) is None:
        raise AppError(400, "invalid_user", "Selected user does not exist.")


def _check_project(db: Session, project_id: int | None) -> None:
    if project_id is not None and db.get(Project, project_id) is None:
        raise AppError(400, "invalid_project", "Selected project does not exist.")


# ---------- Projects ----------


@router.get("/projects", response_model=list[ProjectOut])
def list_projects(_: User = Manage, db: Session = Depends(get_db)) -> list[ProjectOut]:
    projects = list(db.scalars(select(Project).order_by(Project.created_at.desc())))
    stats = _project_stats(db)
    return [_project_out(p, stats) for p in projects]


@router.post("/projects", response_model=ProjectOut, status_code=201)
def create_project(payload: ProjectIn, user: User = Manage, db: Session = Depends(get_db)) -> ProjectOut:
    _check_user(db, payload.owner_id)
    project = Project(**payload.model_dump(), created_by=user.id)
    db.add(project)
    db.flush()
    log_activity(db, "tracker", "project_created", f"Created project “{project.name}”", user_id=user.id, entity_type="project", entity_id=project.id)
    db.commit()
    db.refresh(project)
    return _project_out(project, {})


@router.get("/projects/{project_id}", response_model=ProjectOut)
def get_project(project_id: int, _: User = Manage, db: Session = Depends(get_db)) -> ProjectOut:
    project = db.get(Project, project_id)
    if project is None:
        raise not_found("Project")
    return _project_out(project, _project_stats(db, [project_id]))


@router.put("/projects/{project_id}", response_model=ProjectOut)
def update_project(project_id: int, payload: ProjectIn, user: User = Manage, db: Session = Depends(get_db)) -> ProjectOut:
    project = db.get(Project, project_id)
    if project is None:
        raise not_found("Project")
    _check_user(db, payload.owner_id)
    old_status = project.status
    for k, v in payload.model_dump().items():
        setattr(project, k, v)
    summary = f"Updated project “{project.name}”"
    if old_status != project.status:
        summary = f"Project “{project.name}” moved to {project.status.replace('_', ' ')}"
    log_activity(db, "tracker", "project_updated", summary, user_id=user.id, entity_type="project", entity_id=project.id)
    db.commit()
    return _project_out(project, _project_stats(db, [project_id]))


@router.delete("/projects/{project_id}", status_code=204)
def delete_project(project_id: int, user: User = Manage, db: Session = Depends(get_db)) -> Response:
    project = db.get(Project, project_id)
    if project is None:
        raise not_found("Project")
    log_activity(db, "tracker", "project_deleted", f"Deleted project “{project.name}” and its tasks", user_id=user.id)
    db.delete(project)
    db.commit()
    return Response(status_code=204)


# ---------- Tasks ----------


@router.get("/tasks", response_model=list[TaskOut])
def list_tasks(
    project_id: int | None = None,
    status: str | None = Query(default=None, max_length=20),
    priority: str | None = Query(default=None, max_length=20),
    assignee_id: int | None = None,
    q: str | None = Query(default=None, max_length=200),
    _: User = Manage,
    db: Session = Depends(get_db),
) -> list[TaskOut]:
    query = select(Task).options(selectinload(Task.subtasks))
    if project_id:
        query = query.where(Task.project_id == project_id)
    if status:
        query = query.where(Task.status == status)
    if priority:
        query = query.where(Task.priority == priority)
    if assignee_id:
        query = query.where(Task.assignee_id == assignee_id)
    if q:
        like = f"%{q.strip()}%"
        query = query.where(or_(Task.title.ilike(like), Task.description.ilike(like), Task.notes.ilike(like)))
    rows = db.scalars(query.order_by(Task.position, Task.id.desc()).limit(5000))
    return [_task_out(t) for t in rows]


def _notify_assignee(db: Session, task: Task, actor: User) -> None:
    if task.assignee_id and task.assignee_id != actor.id:
        notify(
            db,
            pref_key="task_assignments",
            type="task_assigned",
            title=f"Task assigned: {task.title}",
            body=f"{task_code(task.id)} assigned by {actor.name}",
            link="/tracker/tasks",
            user_ids=[task.assignee_id],
        )


@router.post("/tasks", response_model=TaskOut, status_code=201)
def create_task(payload: TaskCreate, user: User = Manage, db: Session = Depends(get_db)) -> TaskOut:
    _check_project(db, payload.project_id)
    _check_user(db, payload.assignee_id)
    data = payload.model_dump(exclude={"subtasks"})
    task = Task(**data, created_by=user.id)
    if task.status == "completed":
        task.completed_at = utcnow()
    task.position = (db.scalar(select(func.max(Task.position)).where(Task.status == task.status)) or 0) + 1
    db.add(task)
    db.flush()
    for i, st in enumerate(payload.subtasks):
        db.add(Subtask(task_id=task.id, title=st.title.strip(), is_done=st.is_done, position=i))
    log_activity(db, "tracker", "task_created", f"Created {task_code(task.id)} “{task.title}”", user_id=user.id, entity_type="task", entity_id=task.id)
    _notify_assignee(db, task, user)
    db.commit()
    db.refresh(task)
    return _task_out(task)


@router.get("/tasks/{task_id}", response_model=TaskOut)
def get_task(task_id: int, _: User = Manage, db: Session = Depends(get_db)) -> TaskOut:
    task = db.get(Task, task_id)
    if task is None:
        raise not_found("Task")
    return _task_out(task)


@router.put("/tasks/{task_id}", response_model=TaskOut)
def update_task(task_id: int, payload: TaskUpdate, user: User = Manage, db: Session = Depends(get_db)) -> TaskOut:
    task = db.get(Task, task_id)
    if task is None:
        raise not_found("Task")
    changes = payload.model_dump(exclude_unset=True)
    if "title" in changes and not changes["title"]:
        raise AppError(400, "title_required", "Title is required.")
    if "project_id" in changes:
        _check_project(db, changes["project_id"])
    if "assignee_id" in changes:
        _check_user(db, changes["assignee_id"])
    for k in ("priority", "status"):
        if k in changes and changes[k] is None:
            changes.pop(k)

    start = changes.get("start_date", task.start_date)
    due = changes.get("due_date", task.due_date)
    if start and due and due < start:
        raise AppError(400, "invalid_dates", "Due date must be on or after the start date.")

    old_status, old_assignee = task.status, task.assignee_id
    for k, v in changes.items():
        setattr(task, k, v)

    if task.status != old_status:
        task.completed_at = utcnow() if task.status == "completed" else None
        log_activity(db, "tracker", "task_status", f"{task_code(task.id)} moved to {STATUS_LABEL.get(task.status, task.status)}", user_id=user.id, entity_type="task", entity_id=task.id)
    elif set(changes) - {"position"}:
        log_activity(db, "tracker", "task_updated", f"Updated {task_code(task.id)} “{task.title}”", user_id=user.id, entity_type="task", entity_id=task.id)
    if task.assignee_id != old_assignee:
        _notify_assignee(db, task, user)
    db.commit()
    db.refresh(task)
    return _task_out(task)


@router.delete("/tasks/{task_id}", status_code=204)
def delete_task(task_id: int, user: User = Manage, db: Session = Depends(get_db)) -> Response:
    task = db.get(Task, task_id)
    if task is None:
        raise not_found("Task")
    log_activity(db, "tracker", "task_deleted", f"Deleted {task_code(task.id)} “{task.title}”", user_id=user.id)
    db.delete(task)
    db.commit()
    return Response(status_code=204)


# ---------- Subtasks ----------


@router.post("/tasks/{task_id}/subtasks", response_model=SubtaskOut, status_code=201)
def add_subtask(task_id: int, payload: SubtaskIn, _: User = Manage, db: Session = Depends(get_db)) -> Subtask:
    task = db.get(Task, task_id)
    if task is None:
        raise not_found("Task")
    pos = (db.scalar(select(func.max(Subtask.position)).where(Subtask.task_id == task_id)) or 0) + 1
    st = Subtask(task_id=task_id, title=payload.title.strip(), is_done=payload.is_done, position=pos)
    db.add(st)
    db.commit()
    db.refresh(st)
    return st


@router.put("/subtasks/{subtask_id}", response_model=SubtaskOut)
def update_subtask(subtask_id: int, payload: SubtaskIn, _: User = Manage, db: Session = Depends(get_db)) -> Subtask:
    st = db.get(Subtask, subtask_id)
    if st is None:
        raise not_found("Subtask")
    st.title = payload.title.strip()
    st.is_done = payload.is_done
    db.commit()
    return st


@router.delete("/subtasks/{subtask_id}", status_code=204)
def delete_subtask(subtask_id: int, _: User = Manage, db: Session = Depends(get_db)) -> Response:
    st = db.get(Subtask, subtask_id)
    if st is None:
        raise not_found("Subtask")
    db.delete(st)
    db.commit()
    return Response(status_code=204)


@router.get("/tracker/activity", response_model=list[ActivityOut])
def tracker_activity(
    limit: int = Query(default=200, ge=1, le=1000), _: User = Manage, db: Session = Depends(get_db)
) -> list[ActivityLog]:
    return list(db.scalars(select(ActivityLog).where(ActivityLog.module == "tracker").order_by(ActivityLog.id.desc()).limit(limit)))
