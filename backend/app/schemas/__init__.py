"""Pydantic request schemas for HK Connect."""

from __future__ import annotations

from typing import Literal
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


class MessagePart(BaseModel):
    text: str = Field(default="", max_length=4096)
    media_id: int | None = None
    media_filename: str = Field(default="", max_length=255)
    media_mime: str = Field(default="", max_length=120)


class CampaignCreate(BaseModel):
    name: str
    client_name: str = Field("", max_length=150)
    description: str = Field("", max_length=2000)
    campaign_type: str = Field("Follow-up", max_length=80)
    start_date: str | None = None
    daily_limit: int = Field(default=70, ge=1, le=5000)
    skip_weekends: bool = False
    send_mode: Literal["manual", "auto"] = "manual"
    message_body: str
    template_id: int | None = None
    template_name: str = "Custom Message"
    include_opt_out: bool = False
    opt_out_text: str = "Reply STOP to opt out of future messages."
    media_id: int | None = None
    media_filename: str | None = None
    media_mime: str | None = None
    extra_messages: list[MessagePart] = Field(default_factory=list, max_length=19)
    group_id: int | None = None
    contact_ids: list[int] | None = Field(None, max_length=50000)
    expected_count: int | None = Field(None, ge=1, le=50000)


class CampaignUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    client_name: str = Field("", max_length=150)
    description: str = Field("", max_length=2000)
    campaign_type: str = Field("Follow-up", max_length=80)
    message_body: str = Field(min_length=1, max_length=4096)
    include_opt_out: bool = False
    opt_out_text: str = "Reply STOP to opt out of future messages."
    send_mode: Literal["manual", "auto"] = "manual"
    media_id: int | None = None
    media_filename: str | None = None
    media_mime: str | None = None
    extra_messages: list[MessagePart] = Field(default_factory=list, max_length=19)


class TestSendRequest(BaseModel):
    phone: str = Field(min_length=5, max_length=35)
    message_body: str = Field(default="", max_length=4096)
    media_id: int | None = None
    extra_messages: list[MessagePart] = Field(default_factory=list, max_length=19)


class BatchPlanPreviewRequest(BaseModel):
    eligible_count: int = Field(ge=0, le=50000)
    daily_limit: int = Field(ge=1)
    start_date: str
    skip_weekends: bool = False


class OutcomeRequest(BaseModel):
    outcome: str
    error_reason: str = ""
    notes: str = ""
