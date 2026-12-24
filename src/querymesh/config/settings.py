from functools import lru_cache
from pydantic_settings import BaseSettings,SettingsConfigDict

class Settings(BaseSettings):
    metadata_db_url:str
    readonly_db_url:str
    
    gemini_api_key: str=""
    gemini_model: str="gemini-3.5-flash-lite"
    
    default_row_limit: int=100
    max_row_limit: int=500
    statement_timeout_ms: int=5000
    model_config=SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        
    )
@lru_cache
def get_settings()->Settings:
    return Settings()