from contextlib import asynccontextmanager
from datetime import datetime
import os
import random
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware

from database import get_connection, init_db
from models import CotizacionRequest, EnvioCreate, EnvioUpdateEstado

load_dotenv()

API_KEY_ESPERADA = os.getenv("API_KEY", "rutaexpress-key-2026")


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="Servicio de Envios MARAVILLA",
    description="Microservicio encargado de cotizar envíos, emitir guías y rastrear entregas.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def validar_api_key(x_api_key: str = Header(None)):
    if not x_api_key or x_api_key != API_KEY_ESPERADA:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Acceso denegado: cabecera x-api-key inválida o ausente.",
        )
    return x_api_key


def calcular_tarifa(zona: str, peso_kg: float) -> dict:
    tarifas = {
        "LOCAL": {"base": 60.0, "por_kg": 10.0, "tiempo": "24 horas"},
        "NACIONAL": {"base": 120.0, "por_kg": 22.0, "tiempo": "2 a 4 días hábiles"},
        "EXPRESS": {"base": 220.0, "por_kg": 35.0, "tiempo": "Mismo día / 12 horas"},
    }
    config = tarifas[zona]
    costo = round(config["base"] + (config["por_kg"] * peso_kg), 2)
    return {
        "zona": zona,
        "peso_total_kg": peso_kg,
        "costo_envio": costo,
        "tiempo_estimado": config["tiempo"],
    }


@app.get("/api/health")
def health_check():
    return {"servicio": "logistica", "estado": "ACTIVO", "puerto": 8002}


# Cotizar tarifa de envío (consumido por el Orquestador antes de confirmar el pedido)
@app.post("/api/envios/cotizar", dependencies=[Depends(validar_api_key)])
def cotizar_envio(solicitud: CotizacionRequest):
    return calcular_tarifa(solicitud.zona, solicitud.peso_total_kg)


# 1. CREATE - Generar nueva guía de envío
@app.post(
    "/api/envios",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(validar_api_key)],
)
def crear_envio(envio: EnvioCreate):
    cotizacion = calcular_tarifa(envio.zona, envio.peso_total_kg)
    guia = f"GUIA-{random.randint(1001, 99999)}"
    ahora = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        INSERT INTO envios (guia, pedido_id, destinatario, direccion, zona, peso_total_kg, costo_envio, estado, fecha_creacion, ultima_actualizacion)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            guia,
            envio.pedido_id,
            envio.destinatario.strip(),
            envio.direccion.strip(),
            envio.zona,
            envio.peso_total_kg,
            cotizacion["costo_envio"],
            "PENDIENTE",
            ahora,
            ahora,
        ),
    )
    conn.commit()
    nuevo = conn.execute(
        "SELECT * FROM envios WHERE id = ?", (cursor.lastrowid,)
    ).fetchone()
    conn.close()

    return {
        "mensaje": "Guía de envío generada",
        "tiempo_estimado": cotizacion["tiempo_estimado"],
        "envio": dict(nuevo),
    }


# 2. READ ALL - Listar todos los envíos
@app.get("/api/envios", dependencies=[Depends(validar_api_key)])
def listar_envios():
    conn = get_connection()
    filas = conn.execute("SELECT * FROM envios ORDER BY id DESC").fetchall()
    conn.close()
    return [dict(fila) for fila in filas]


# 3. READ ONE - Rastrear envío por número de guía
@app.get("/api/envios/{guia}", dependencies=[Depends(validar_api_key)])
def consultar_guia(guia: str):
    conn = get_connection()
    fila = conn.execute(
        "SELECT * FROM envios WHERE guia = ?", (guia.upper(),)
    ).fetchone()
    conn.close()

    if not fila:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No se encontró ningún envío con la guía '{guia}'.",
        )
    return dict(fila)


# 4. UPDATE - Actualizar estado de entrega
@app.put("/api/envios/{guia}", dependencies=[Depends(validar_api_key)])
def actualizar_estado_envio(guia: str, datos: EnvioUpdateEstado):
    conn = get_connection()
    fila = conn.execute(
        "SELECT * FROM envios WHERE guia = ?", (guia.upper(),)
    ).fetchone()

    if not fila:
        conn.close()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No existe la guía '{guia}'.",
        )

    ahora = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    conn.execute(
        "UPDATE envios SET estado = ?, ultima_actualizacion = ? WHERE guia = ?",
        (datos.estado, ahora, guia.upper()),
    )
    conn.commit()
    actualizado = conn.execute(
        "SELECT * FROM envios WHERE guia = ?", (guia.upper(),)
    ).fetchone()
    conn.close()

    return {"mensaje": "Estado de entrega actualizado", "envio": dict(actualizado)}


# 5. DELETE - Eliminar registro de envío
@app.delete("/api/envios/{guia}", dependencies=[Depends(validar_api_key)])
def eliminar_envio(guia: str):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM envios WHERE guia = ?", (guia.upper(),))
    conn.commit()
    eliminados = cursor.rowcount
    conn.close()

    if eliminados == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No existe la guía '{guia}'.",
        )
    return {"mensaje": f"Registro de guía '{guia.upper()}' eliminado."}