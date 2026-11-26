from contextlib import asynccontextmanager
import os
import sqlite3
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware

from database import get_connection, init_db
from models import MovimientoStock, ProductoCreate, ProductoUpdate

load_dotenv()

API_KEY_ESPERADA = os.getenv("API_KEY", "rutaexpress-key-2026")


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="Servicio de Envios MARAVILLA",
    description="Microservicio autónomo encargado de gestionar productos y existencias.",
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


@app.get("/api/health")
def health_check():
    return {"servicio": "inventario", "estado": "ACTIVO", "puerto": 8001}


# 1. READ ALL - Consultar todos los productos
@app.get("/api/productos", dependencies=[Depends(validar_api_key)])
def listar_productos():
    conn = get_connection()
    filas = conn.execute("SELECT * FROM productos ORDER BY id ASC").fetchall()
    conn.close()
    return [dict(fila) for fila in filas]


# 2. READ ONE - Consultar un producto por código
@app.get("/api/productos/{codigo}", dependencies=[Depends(validar_api_key)])
def obtener_producto(codigo: str):
    conn = get_connection()
    fila = conn.execute(
        "SELECT * FROM productos WHERE codigo = ?", (codigo.upper(),)
    ).fetchone()
    conn.close()

    if not fila:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"El producto con código '{codigo}' no existe en el catálogo.",
        )
    return dict(fila)


# 3. CREATE - Registrar un nuevo producto
@app.post(
    "/api/productos",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(validar_api_key)],
)
def crear_producto(producto: ProductoCreate):
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            INSERT INTO productos (codigo, nombre, categoria, precio, peso_kg, stock)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                producto.codigo.upper(),
                producto.nombre.strip(),
                producto.categoria.strip(),
                producto.precio,
                producto.peso_kg,
                producto.stock,
            ),
        )
        conn.commit()
        nuevo = conn.execute(
            "SELECT * FROM productos WHERE id = ?", (cursor.lastrowid,)
        ).fetchone()
        return {"mensaje": "Producto registrado exitosamente", "producto": dict(nuevo)}
    except sqlite3.IntegrityError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Ya existe un producto registrado con el código '{producto.codigo}'.",
        )
    finally:
        conn.close()


# 4. UPDATE - Modificar datos o stock de un producto
@app.put("/api/productos/{codigo}", dependencies=[Depends(validar_api_key)])
def actualizar_producto(codigo: str, datos: ProductoUpdate):
    conn = get_connection()
    existente = conn.execute(
        "SELECT * FROM productos WHERE codigo = ?", (codigo.upper(),)
    ).fetchone()

    if not existente:
        conn.close()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No se puede actualizar: el producto '{codigo}' no existe.",
        )

    actual = dict(existente)
    nombre = datos.nombre.strip() if datos.nombre is not None else actual["nombre"]
    categoria = (
        datos.categoria.strip() if datos.categoria is not None else actual["categoria"]
    )
    precio = datos.precio if datos.precio is not None else actual["precio"]
    peso_kg = datos.peso_kg if datos.peso_kg is not None else actual["peso_kg"]
    stock = datos.stock if datos.stock is not None else actual["stock"]

    conn.execute(
        """
        UPDATE productos
        SET nombre = ?, categoria = ?, precio = ?, peso_kg = ?, stock = ?
        WHERE codigo = ?
        """,
        (nombre, categoria, precio, peso_kg, stock, codigo.upper()),
    )
    conn.commit()
    actualizado = conn.execute(
        "SELECT * FROM productos WHERE codigo = ?", (codigo.upper(),)
    ).fetchone()
    conn.close()
    return {"mensaje": "Producto actualizado", "producto": dict(actualizado)}


# 5. DELETE - Eliminar un producto
@app.delete("/api/productos/{codigo}", dependencies=[Depends(validar_api_key)])
def eliminar_producto(codigo: str):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM productos WHERE codigo = ?", (codigo.upper(),))
    conn.commit()
    filas_afectadas = cursor.rowcount
    conn.close()

    if filas_afectadas == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"El producto '{codigo}' no existe.",
        )
    return {"mensaje": f"Producto '{codigo.upper()}' eliminado del inventario."}


# Operación de Negocio: Descontar stock al confirmar pedido
@app.post("/api/productos/{codigo}/descontar", dependencies=[Depends(validar_api_key)])
def descontar_stock(codigo: str, movimiento: MovimientoStock):
    conn = get_connection()
    fila = conn.execute(
        "SELECT * FROM productos WHERE codigo = ?", (codigo.upper(),)
    ).fetchone()

    if not fila:
        conn.close()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Producto '{codigo}' no encontrado.",
        )

    producto = dict(fila)
    if producto["stock"] < movimiento.cantidad:
        conn.close()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Stock insuficiente para '{producto['nombre']}'. Disponible: {producto['stock']}, solicitado: {movimiento.cantidad}.",
        )

    nuevo_stock = producto["stock"] - movimiento.cantidad
    conn.execute(
        "UPDATE productos SET stock = ? WHERE codigo = ?",
        (nuevo_stock, codigo.upper()),
    )
    conn.commit()
    conn.close()

    return {
        "mensaje": "Stock descontado correctamente",
        "codigo": codigo.upper(),
        "cantidad_descontada": movimiento.cantidad,
        "stock_restante": nuevo_stock,
    }


# Operación de Compensación: Reponer stock si un pedido falla o se cancela
@app.post("/api/productos/{codigo}/reponer", dependencies=[Depends(validar_api_key)])
def reponer_stock(codigo: str, movimiento: MovimientoStock):
    conn = get_connection()
    fila = conn.execute(
        "SELECT * FROM productos WHERE codigo = ?", (codigo.upper(),)
    ).fetchone()

    if not fila:
        conn.close()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Producto '{codigo}' no encontrado.",
        )

    nuevo_stock = dict(fila)["stock"] + movimiento.cantidad
    conn.execute(
        "UPDATE productos SET stock = ? WHERE codigo = ?",
        (nuevo_stock, codigo.upper()),
    )
    conn.commit()
    conn.close()

    return {
        "mensaje": "Stock repuesto correctamente",
        "codigo": codigo.upper(),
        "stock_actual": nuevo_stock,
    }