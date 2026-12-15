from app.config import Settings, to_psycopg_url

URL = "postgresql://demo:s3cret@localhost:6543/postgres"


def test_prisma_url_becomes_psycopg_url():
    url = to_psycopg_url(f"{URL}?pgbouncer=true&connection_limit=1&sslmode=require")
    assert url.drivername == "postgresql+psycopg"
    assert dict(url.query) == {"sslmode": "require"}
    assert url.password == "s3cret"


def test_settings_never_show_the_password():
    settings = Settings(database_url=URL, direct_url=URL, _env_file=None)
    assert "s3cret" not in repr(settings)
    assert "s3cret" not in str(settings.app_db_url)
