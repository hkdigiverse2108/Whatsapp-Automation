"""Pydantic request schemas for HK Connect."""

from __future__ import annotations

from pydantic import BaseModel, Field


class ContactCreate(BaseModel):
    name: str = ""
    phone: str
    country_code: str = ""
    company: str = ""
    email: str = ""
    city: str = ""
    consent_status: str = "pending"
    consent_date: str | None = None
    consent_source: str = ""
    notes: str = ""
    tags: str = ""
    group_ids: list[int] = Field(default_factory=list)


class ContactUpdate(BaseModel):
    group_ids: list[int] | None = None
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
    description: str = Field("", max_length=2000)
    color: str = "#128C7E"


class ConsentUpdateRequest(BaseModel):
    status: str
    source: str = ""
    consent_date: str | None = None
    verified_by: str = "local_user"
    notes: str = ""


class TemplateCreate(BaseModel):
    header: str = Field("", max_length=100)
    footer: str = Field("", max_length=160)
    language: str = Field("EN", max_length=10)
    status: str = Field("Ready", pattern="^(Ready|Draft|Archived)$")
    link: str = Field("", max_length=350, pattern="^(https://[^ ]+|)$")
    link_label: str = Field("", max_length=40)
    name: str
    category: str = "Custom"
    body: str
    include_opt_out: bool = False
    opt_out_text: str = "Reply STOP to opt out of future messages."


class TemplateUpdate(BaseModel):
    header: str | None = Field(None, max_length=100)
    footer: str | None = Field(None, max_length=160)
    language: str | None = Field(None, max_length=10)
    status: str | None = Field(None, pattern="^(Ready|Draft|Archived)$")
    link: str | None = Field(None, max_length=350, pattern="^(https://[^ ]+|)$")
    link_label: str | None = Field(None, max_length=40)
    name: str | None = None
    category: str | None = None
    body: str | None = None
    include_opt_out: bool | None = None
    opt_out_text: str | None = None


class CampaignCreate(BaseModel):
    name: str
    client_name: str = Field("", max_length=150)
    description: str = Field("", max_length=2000)
    campaign_type: str = Field("Follow-up", max_length=80)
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
    contact_ids: list[int] | None = Field(None, max_length=50000)
    expected_count: int | None = Field(None, ge=1, le=50000)


class BatchPlanPreviewRequest(BaseModel):
    eligible_count: int = Field(ge=0, le=50000)
    daily_limit: int = Field(ge=1)
    start_date: str
    skip_weekends: bool = False


class OutcomeRequest(BaseModel):
    outcome: str
    error_reason: str = ""
    notes: str = ""
