"""Jewellery models (designs)."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crud import apply_changes, commit_or_409, get_or_404
from app.db import get_db
from app.models import Model
from app.schemas.common import DataResponse, MessageResponse
from app.schemas.masters import ModelCreate, ModelOut, ModelUpdate

router = APIRouter(prefix="/models", tags=["models"])
Db = Annotated[Session, Depends(get_db)]

_CONFLICTS = {"models_code_key": "Another model already has this code"}


@router.get("", response_model=DataResponse[list[ModelOut]])
def list_models(db: Db):
    return {"data": db.scalars(select(Model).order_by(Model.created_at.desc(), Model.id)).all()}


@router.post("", response_model=DataResponse[ModelOut], status_code=201)
def create_model(body: ModelCreate, db: Db):
    model = Model(**body.changes())
    db.add(model)
    commit_or_409(db, _CONFLICTS)
    return {"data": model}


@router.patch("/{model_id}", response_model=DataResponse[ModelOut])
def update_model(model_id: str, body: ModelUpdate, db: Db):
    model = get_or_404(db, Model, model_id, "Model")
    apply_changes(model, body.changes())
    commit_or_409(db, _CONFLICTS)
    return {"data": model}


@router.delete("/{model_id}")
def delete_model(model_id: str, db: Db) -> MessageResponse:
    """Orders of this model stay; the database clears their model."""
    db.delete(get_or_404(db, Model, model_id, "Model"))
    db.commit()
    return MessageResponse(message="Deleted successfully")
