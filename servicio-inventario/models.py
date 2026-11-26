from typing import Optional
from pydantic import BaseModel, Field


class ProductoCreate(BaseModel):
    codigo: str = Field(..., min_length=3, max_length=20, example="PROD-005")
    nombre: str = Field(..., min_length=3, max_length=100, example="Audífonos Studio")
    categoria: str = Field(..., min_length=3, max_length=50, example="Audio")
    precio: float = Field(..., gt=0, example=1499.90)
    peso_kg: float = Field(..., gt=0, example=0.45)
    stock: int = Field(..., ge=0, example=15)


class ProductoUpdate(BaseModel):
    nombre: Optional[str] = Field(None, min_length=3, max_length=100)
    categoria: Optional[str] = Field(None, min_length=3, max_length=50)
    precio: Optional[float] = Field(None, gt=0)
    peso_kg: Optional[float] = Field(None, gt=0)
    stock: Optional[int] = Field(None, ge=0)


class MovimientoStock(BaseModel):
    cantidad: int = Field(..., gt=0, description="Cantidad de unidades a descontar o reponer")