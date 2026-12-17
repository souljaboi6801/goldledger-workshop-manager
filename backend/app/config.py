"""Application settings, read from backend/.env (gitignored) or the environment."""

from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL, make_url

BACKEND_DIR = Path(__file__).resolve().parent.parent

# Query options that Prisma understands but libpq/psycopg rejects.
PRISMA_ONLY_PARAMS = ("pgbouncer", "connection_limit", "pool_timeout", "schema")


def to_psycopg_url(raw: str) -> URL:
    """Turn a Supabase/Prisma style URL into a SQLAlchemy + psycopg 3 URL."""
    url = make_url(raw)
    return url.set(drivername="postgresql+psycopg").difference_update_query(PRISMA_ONLY_PARAMS)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env", env_ignore_empty=True, extra="ignore"
    )

    # SecretStr keeps the passwords out of logs, reprs and tracebacks.
    database_url: SecretStr  # transaction pooler (6543): the running API
    direct_url: SecretStr  # session pooler (5432): Alembic only
    supabase_url: str
    supabase_jwks_url: str
    frontend_url: str  # the only origin allowed by CORS
    shop_name: str = "Demo Jewellery Works"
    # Optional so the API can start without email; requesting a code then fails.
    admin_2fa_email: str | None = None
    resend_api_key: SecretStr | None = None
    resend_from: str | None = None
    twilio_account_sid: str | None = None
    twilio_auth_token: SecretStr | None = None
    twilio_whatsapp_from: str | None = None
    # Comma separated. Only these numbers can receive WhatsApp messages. Empty: nobody.
    whatsapp_allowed_numbers: str = ""
    # Switches "Try the live demo" off. It only ever works on gold-due-dev.
    demo_enabled: bool = True
    # GitHub Actions sends this to start the /jobs endpoints. Empty: they stay closed.
    cron_secret: SecretStr | None = None
    vercel: bool = False  # set by Vercel itself
    # The Shop Assistant (decision 10). A model without its key is left out; none: switched off.
    llm_provider: str = "google"
    llm_model: str = "gemini-3.5-flash-lite"
    llm_fallback_provider: str | None = "groq"
    llm_fallback_model: str | None = "openai/gpt-oss-120b"
    google_api_key: SecretStr | None = None
    groq_api_key: SecretStr | None = None
    # Chats for the whole shop per day, demo visitors and owner together.
    ai_chats_per_day: int = 300
    # One spending cap for all AI use in a day (chat, voice, morning run), owner and demo together.
    # The free plans cost nothing; the cap prices tokens at AI_PRICE_* so a paid key stays safe.
    # The default prices are a deliberately high estimate, so the cap stops early rather than late.
    ai_daily_budget_usd: float = 1.0
    ai_price_input_per_million: float = 0.50
    ai_price_output_per_million: float = 3.00
    ai_price_per_transcription: float = 0.002
    # Speech to text for voice notes (decision 48).
    stt_provider: str = "groq"
    stt_model: str = "whisper-large-v3"
    # LangSmith tracing: off without a key. In production only a share of runs is traced.
    langsmith_tracing: bool = False
    langsmith_api_key: SecretStr | None = None
    langsmith_project: str = "goldledger"
    langsmith_sampling_rate: float = 1.0

    @property
    def app_db_url(self) -> URL:
        return to_psycopg_url(self.database_url.get_secret_value())

    @property
    def migration_db_url(self) -> URL:
        return to_psycopg_url(self.direct_url.get_secret_value())

    @property
    def jwt_issuer(self) -> str:
        return f"{self.supabase_url.rstrip('/')}/auth/v1"


@lru_cache
def get_settings() -> Settings:
    return Settings()
