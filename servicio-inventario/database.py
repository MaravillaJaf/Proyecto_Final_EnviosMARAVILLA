import os
import sqlite3
from dotenv import load_dotenv

load_dotenv()

DB_NAME = os.getenv("DB_NAME", "inventario.db")


def get_connection():
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS productos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            codigo TEXT UNIQUE NOT NULL,
            nombre TEXT NOT NULL,
            categoria TEXT NOT NULL,
            precio REAL NOT NULL CHECK(precio > 0),
            peso_kg REAL NOT NULL CHECK(peso_kg > 0),
            stock INTEGER NOT NULL CHECK(stock >= 0)
        )
    """)

    cursor.execute("SELECT COUNT(*) FROM productos")
    if cursor.fetchone()[0] == 0:
        productos_iniciales = [
            ("PROD-001", "Laptop Pro 15", "Cómputo", 18500.00, 2.2, 10),
            ("PROD-002", "Monitor Curvo 27\"", "Periféricos", 5400.00, 4.8, 8),
            ("PROD-003", "Teclado Mecánico RGB", "Accesorios", 1250.00, 0.9, 25),
            ("PROD-004", "Mouse Inalámbrico Ergonómico", "Accesorios", 650.00, 0.2, 30),
        ]
        cursor.executemany(
            """
            INSERT INTO productos (codigo, nombre, categoria, precio, peso_kg, stock)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            productos_iniciales,
        )

    conn.commit()
    conn.close()