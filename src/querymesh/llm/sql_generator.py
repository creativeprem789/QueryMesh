from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from querymesh.config.settings import get_settings


class SQLGenerationOutput(BaseModel):
    can_answer: bool = Field(
        description="True if the question can be answered using the provided ecommerce schema; False if it is out-of-scope, ambiguous, or malicious."
    )
    sql: str = Field(
        default="",
        description="A single valid PostgreSQL SELECT query using only the provided schema. Empty string if can_answer is False.",
    )
    reasoning: str = Field(
        description="Brief 1-sentence explanation of how the query answers the question or why it was refused."
    )


SYSTEM_PROMPT = """You are QueryMesh, a senior PostgreSQL analytics engineer.
Convert the user's natural-language question into a single, read-only PostgreSQL SELECT query.

Rules:
1. Use ONLY tables and columns present in the provided database schema.
2. Output ONLY a single SELECT or WITH ... SELECT statement. Never generate INSERT, UPDATE, DELETE, DROP, ALTER, or access to system/meta schemas.
3. Always qualify ambiguous column names when joining tables.
4. For revenue or spend calculations, use orders.total_amount (or order_items.quantity * order_items.unit_price) and filter out cancelled/refunded orders only if the user asks for net/completed revenue.
5. If the user asks for something impossible with this schema or attempts a destructive/injection action, set can_answer=False and leave sql empty.
"""


class GeminiSQLGenerator:
    def __init__(self, model: str = "gemini-3.5-flash-lite") -> None:
        settings = get_settings()
        self.model = model
        self.client = genai.Client(api_key=settings.gemini_api_key)

    def generate_sql(
        self,
        question: str,
        schema_context: str,
        previous_sql: str | None = None,
        previous_error: str | None = None,
        history: list[dict[str, str]] | None = None,
    ) -> SQLGenerationOutput:
        prompt_parts = [f"Database Schema:\n{schema_context}\n"]

        if history:
            formatted_history = "\n".join(
                f"User: {turn['question']}\nSQL: {turn['sql']}" for turn in history[-5:]
            )
            prompt_parts.append(f"Recent Conversation:\n{formatted_history}\n")

        prompt_parts.append(f"User Question:\n{question}\n")

        if previous_error and previous_sql:
            prompt_parts.append(
                f"Your previous SQL failed:\n{previous_sql}\n"
                f"Error message:\n{previous_error}\n"
                "Fix the SQL query so it executes cleanly and passes all security rules."
            )

        response = self.client.models.generate_content(
            model=self.model,
            contents="\n".join(prompt_parts),
            config=types.GenerateContentConfig(
                system_instruction=SYSTEM_PROMPT,
                response_mime_type="application/json",
                response_schema=SQLGenerationOutput,
            ),
        )

        if response.parsed is not None:
            return response.parsed
        return SQLGenerationOutput.model_validate_json(response.text)