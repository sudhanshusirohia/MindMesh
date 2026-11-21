from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

load_dotenv()


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    llm_wrapper_url: str = "http://localhost:9000"
    claude_model: str = "claude/claude-sonnet-4-6"
    chatgpt_model: str = "codex/gpt-6-astra"
    gemini_model: str = "gemini/gemini-3.1-flash-lite"

    max_rounds: int = 5
    default_rounds: int = 3


settings = Settings()
