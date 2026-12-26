"""Pydantic request schemas for HK Connect."""
from __future__ import annotations

from typing import Any
from pydantic import BaseModel, Field


class ContactCreate(BaseModel):
    name: str = ""
    phone: str
    country_code: str = "+91"
    company: str = ""
    email: str = ""
    city: str = ""
    consent_status: str = "opted_in"
    consent_date: str | None = None
    consent_source: str = ""
    notes: str = ""
    tags: str = ""
    group_ids: list[int] = Field(default_factory=list)


class ContactUpdate(BaseModel):
    name: str | None = None
    phone: str | None = None
    country_code: str | None = None
    company: str | None = None
    email: str | None = None
    city: str | None = None
    consent_status: str | None = None
    consent_date: str | None = None
    consent_source: str | None = None
    notes: str | None = None
    tags: str | None = None


class GroupCreate(BaseModel):
    name: str
    description: str = ""
    color: str = "#128C7E"


class ConsentUpdateRequest(BaseModel):
    status: str
    source: str = ""
    consent_date: str | None = None
    verified_by: str = "local_user"
    notes: str = ""


class SuppressionCreate(BaseModel):
    phone: str
    reason: str = "Unsubscribed / Opted out"
    source: str = "manual"


class TemplateCreate(BaseModel):
    name: str
    category: str = "Custom"
    body: str
    include_opt_out: bool = False
    opt_out_text: str = "Reply STOP to opt out of future messages."


class TemplateUpdate(BaseModel):
    name: str | None = None
    category: str | None = None
    body: str | None = None
    include_opt_out: bool | None = None
    opt_out_text: str | None = None


class CampaignCreate(BaseModel):
    name: str
    client_name: str = ""
    description: str = ""
    campaign_type: str = "Follow-up"
    start_date: str | None = None
    daily_limit: int = Field(default=70, ge=1, le=5000)
    skip_weekends: bool = False
    message_body: str
    template_id: int | None = None
    template_name: str = "Custom Message"
    include_opt_out: bool = False
    opt_out_text: str = "Reply STOP to opt out of future messages."
    media_filename: str | None = None
    group_id: int | None = None
    contact_ids: list[int] | None = None


class CampaignUpdate(BaseModel):
    name: str | None = None
    client_name: str | None = None
    description: str | None = None
    campaign_type: str | None = None
    status: str | None = None
    daily_limit: int | None = Field(default=None, ge=1, le=5000)
    skip_weekends: bool | None = None


class BatchPlanPreviewRequest(BaseModel):
    eligible_count: int = Field(ge=0)
    daily_limit: int = Field(ge=1)
    start_date: str
    skip_weekends: bool = False


class RegenerateBatchesRequest(BaseModel):
    daily_limit: int = Field(ge=1, le=5000)


class OutcomeRequest(BaseModel):
    outcome: str
    error_reason: str = ""
    notes: str = ""


class SimulateRequest(BaseModel):
    count: int = Field(default=10, ge=1, le=200)
    failure_rate: float = Field(default=0.05, ge=0.0, le=0.5)


class OpenChatRequest(BaseModel):
    phone: str
    message: str


class SettingsUpdateRequest(BaseModel):
    values: dict[str, Any]
