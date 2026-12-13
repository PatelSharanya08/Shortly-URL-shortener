"""
Database connection helper for the ML anomaly-detection job.

Reads the same kind of Postgres connection info your backend/.env already has --
align these var names with whatever you're actually using in config/db.ts (DB_HOST,
DB_PORT, etc.) rather than introducing a second naming convention for the same DB.
"""
import os
import psycopg2
import psycopg2.extras
from dotenv import load_dotenv

load_dotenv()


def get_connection():
    """
    Returns a new psycopg2 connection. Opened fresh per run rather than pooled --
    this script runs as a periodic batch job (see anomaly_detector.py's __main__
    loop), not a long-lived request-serving process, so connection pooling would
    add complexity without a real benefit here.
    """
    return psycopg2.connect(
        host=os.environ.get("DB_HOST", "localhost"),
        port=os.environ.get("DB_PORT", "5432"),
        dbname=os.environ.get("DB_NAME", "url_shortener"),
        user=os.environ.get("DB_USER", "postgres"),
        password=os.environ.get("DB_PASSWORD", ""),
        cursor_factory=psycopg2.extras.RealDictCursor,
    )