from typing import Literal
from pydantic import BaseModel, Field

ZonaEnvio = Literal["LOCAL", "NACIONAL", "EXPRESS"]
EstadoEntrega = Literal["PENDIENTE", "EN_RUTA", "ENTREGADO", "CANCELADO"]


class CotizacionRequest(BaseModel):
    zona: ZonaEnvio = Field(..., example="LOCAL")
    peso_total_kg: float = Field(..., gt=0, example=2.5)


class EnvioCreate(BaseModel):
    pedido_id: str = Field(..., min_length=3, example="PED-1001")
    destinatario: str = Field(..., min_length=3, example="Ana López")
    direccion: str = Field(..., min_length=5, example="Calle 14 Sur 210, Puebla")
    zona: ZonaEnvio = Field(..., example="LOCAL")
    peso_total_kg: float = Field(..., gt=0, example=2.2)


class EnvioUpdateEstado(BaseModel):
    estado: EstadoEntrega = Field(..., example="EN_RUTA")