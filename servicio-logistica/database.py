import os
import sqlite3
from datetime import datetime
from dotenv import load_dotenv

load_dotenv()

DB_NAME = os.getenv("DB_NAME", "logistica.db")


def get_connection():
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS envios (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            guia TEXT UNIQUE NOT NULL,
            pedido_id TEXT NOT NULL,
            destinatario TEXT NOT NULL,
            direccion TEXT NOT NULL,
            zona TEXT NOT NULL,
            peso_total_kg REAL NOT NULL,
            costo_envio REAL NOT NULL,
            estado TEXT NOT NULL,
            fecha_creacion TEXT NOT NULL,
            ultima_actualizacion TEXT NOT NULL
        )
    """)

    cursor.execute("SELECT COUNT(*) FROM envios")
    if cursor.fetchone()[0] == 0:
        ahora = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        cursor.execute(
            """
            INSERT INTO envios (guia, pedido_id, destinatario, direccion, zona, peso_total_kg, costo_envio, estado, fecha_creacion, ultima_actualizacion)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "GUIA-1000",
                "PED-DEMO",
                "Carlos Mendoza",
                "Av. Juárez 450, Centro, Puebla",
                "LOCAL",
                2.5,
                85.00,
                "ENTREGADO",
                ahora,
                ahora,
            ),
        )

    conn.commit()
    conn.close()