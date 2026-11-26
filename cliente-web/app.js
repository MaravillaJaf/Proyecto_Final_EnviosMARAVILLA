const URL_ORQUESTADOR = 'http://127.0.0.1:3000';
const URL_INVENTARIO = 'http://127.0.0.1:8001';
const URL_LOGISTICA = 'http://127.0.0.1:8002';

let catalogoCache = [];

// =========================================================================
// NAVEGACIÓN ENTRE VISTAS
// =========================================================================
function cambiarVista(vista) {
    // Ocultar todas las vistas
    document.getElementById('vista-pedido').classList.add('hidden');
    document.getElementById('vista-agregar').classList.add('hidden');
    document.getElementById('vista-inventario').classList.add('hidden');

    // Quitar estado activo de los botones del menú
    document.getElementById('btnNavPedido').classList.remove('active');
    document.getElementById('btnNavAgregar').classList.remove('active');
    document.getElementById('btnNavInventario').classList.remove('active');

    // Mostrar la vista seleccionada
    if (vista === 'pedido') {
        document.getElementById('vista-pedido').classList.remove('hidden');
        document.getElementById('btnNavPedido').classList.add('active');
    } else if (vista === 'agregar') {
        document.getElementById('vista-agregar').classList.remove('hidden');
        document.getElementById('btnNavAgregar').classList.add('active');
    } else if (vista === 'inventario') {
        document.getElementById('vista-inventario').classList.remove('hidden');
        document.getElementById('btnNavInventario').classList.add('active');
        cargarProductos();
        cargarEnvios();
    }
}

function mostrarAlerta(elementoId, mensaje, tipo = 'success') {
    const alerta = document.getElementById(elementoId);
    alerta.className = `alert alert-${tipo} mt-3 mb-0 small`;
    alerta.textContent = mensaje;
    alerta.classList.remove('hidden');
    setTimeout(() => alerta.classList.add('hidden'), 5000);
}

function obtenerHeaders() {
    const apiKey = document.getElementById('apiKeyInput').value.trim();
    return {
        'Content-Type': 'application/json',
        'x-api-key': apiKey
    };
}

function registrarLog(titulo, detalle, tipo = 'info') {
    const consola = document.getElementById('consolaSOA');
    const hora = new Date().toLocaleTimeString();
    const div = document.createElement('div');
    div.className = `log-entry ${tipo}`;
    div.innerHTML = `<strong>[${hora}] ${titulo}</strong><pre style="white-space: pre-wrap; margin: 2px 0 0 0;">${typeof detalle === 'object' ? JSON.stringify(detalle, null, 2) : detalle}</pre>`;
    consola.prepend(div);
}

// =========================================================================
// DIAGNÓSTICO DE CONECTIVIDAD
// =========================================================================
async function verificarSaludServicios() {
    const bOrq = document.getElementById('badge-orquestador');
    const bInv = document.getElementById('badge-inventario');
    const bLog = document.getElementById('badge-logistica');

    try {
        const res = await fetch(`${URL_ORQUESTADOR}/api/health`);
        const data = await res.json();

        bOrq.className = 'badge badge-on';
        bInv.className = data.servicios.inventario.includes('CONECTADO') ? 'badge badge-on' : 'badge badge-off';
        bLog.className = data.servicios.logistica.includes('CONECTADO') ? 'badge badge-on' : 'badge badge-off';

        registrarLog('GET :3000/api/health (Diagnóstico de Red)', data, 'ok');
    } catch (error) {
        bOrq.className = 'badge badge-off';
        bInv.className = 'badge badge-off';
        bLog.className = 'badge badge-off';
        registrarLog('Error de Red', 'No se pudo conectar con el servidor principal.', 'error');
    }
}

// =========================================================================
// INVENTARIO (:8001)
// =========================================================================
async function cargarProductos() {
    try {
        const res = await fetch(`${URL_INVENTARIO}/api/productos`, {
            headers: obtenerHeaders()
        });
        const data = await res.json();
        if (!res.ok) return;

        catalogoCache = data;
        const select = document.getElementById('selectProducto');
        const tbody = document.getElementById('tablaProductos');
        select.innerHTML = '';
        tbody.innerHTML = '';

        data.forEach(prod => {
            const opt = document.createElement('option');
            opt.value = prod.codigo;
            opt.textContent = `${prod.nombre} - $${prod.precio.toFixed(2)} (${prod.stock} disp.)`;
            select.appendChild(opt);

            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><strong>${prod.codigo}</strong></td>
                <td>${prod.nombre}</td>
                <td>$${prod.precio.toFixed(2)}</td>
                <td>${prod.peso_kg} kg</td>
                <td><span class="badge ${prod.stock > 0 ? 'bg-success-subtle text-success-emphasis' : 'bg-danger-subtle text-danger-emphasis'}">${prod.stock}</span></td>
                <td class="text-center"><button class="btn-danger" onclick="eliminarProducto('${prod.codigo}')">Eliminar</button></td>
            `;
            tbody.appendChild(tr);
        });
    } catch (_) {}
}

async function crearProducto(e) {
    e.preventDefault();
    const payload = {
        codigo: document.getElementById('prodCodigo').value.trim(),
        nombre: document.getElementById('prodNombre').value.trim(),
        categoria: document.getElementById('prodCategoria').value.trim(),
        precio: parseFloat(document.getElementById('prodPrecio').value),
        peso_kg: parseFloat(document.getElementById('prodPeso').value),
        stock: parseInt(document.getElementById('prodStock').value, 10)
    };

    const res = await fetch(`${URL_INVENTARIO}/api/productos`, {
        method: 'POST',
        headers: obtenerHeaders(),
        body: JSON.stringify(payload)
    });
    const data = await res.json();

    if (!res.ok) {
        registrarLog(`POST :8001/api/productos -> Error ${res.status}`, data, 'error');
        mostrarAlerta('alertaProducto', data.detail || 'No se pudo guardar el producto.', 'danger');
        return;
    }

    registrarLog('POST :8001/api/productos -> 201 Created', data, 'ok');
    mostrarAlerta('alertaProducto', `Producto "${payload.nombre}" agregado correctamente al inventario.`, 'success');
    e.target.reset();
    cargarProductos();
}

async function eliminarProducto(codigo) {
    if (!confirm(`¿Seguro que deseas eliminar el producto ${codigo}?`)) return;

    const res = await fetch(`${URL_INVENTARIO}/api/productos/${codigo}`, {
        method: 'DELETE',
        headers: obtenerHeaders()
    });
    const data = await res.json();

    if (!res.ok) {
        registrarLog(`DELETE :8001/api/productos/${codigo} -> Error ${res.status}`, data, 'error');
        return;
    }

    registrarLog(`DELETE :8001/api/productos/${codigo} -> 200 OK`, data, 'ok');
    cargarProductos();
}

// =========================================================================
// LOGÍSTICA (:8002)
// =========================================================================
async function cotizarEnvioPrevio() {
    const codigo = document.getElementById('selectProducto').value;
    const cantidad = parseInt(document.getElementById('cantidadPedido').value, 10) || 1;
    const zona = document.getElementById('zonaEnvio').value;

    const prod = catalogoCache.find(p => p.codigo === codigo);
    if (!prod) return;

    const pesoTotal = Number((prod.peso_kg * cantidad).toFixed(2));
    const payload = { zona, peso_total_kg: pesoTotal };

    const res = await fetch(`${URL_LOGISTICA}/api/envios/cotizar`, {
        method: 'POST',
        headers: obtenerHeaders(),
        body: JSON.stringify(payload)
    });
    const data = await res.json();

    if (!res.ok) {
        registrarLog(`POST :8002/api/envios/cotizar -> Error ${res.status}`, data, 'error');
        return;
    }

    const subtotal = prod.precio * cantidad;
    const total = subtotal + data.costo_envio;
    const box = document.getElementById('resultadoCotizacion');
    box.classList.remove('hidden');
    box.innerHTML = `
        <strong>Resumen estimado:</strong> Productos: $${subtotal.toFixed(2)} + Envío (${pesoTotal} kg): <strong>$${data.costo_envio.toFixed(2)}</strong> = <strong>Total: $${total.toFixed(2)}</strong> (Entrega: ${data.tiempo_estimado})
    `;

    registrarLog('POST :8002/api/envios/cotizar -> 200 OK', data, 'ok');
}

async function cargarEnvios() {
    try {
        const res = await fetch(`${URL_LOGISTICA}/api/envios`, {
            headers: obtenerHeaders()
        });
        const data = await res.json();
        if (!res.ok) return;

        const tbody = document.getElementById('tablaEnvios');
        tbody.innerHTML = '';

        data.forEach(env => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><strong>${env.guia}</strong></td>
                <td>${env.pedido_id}</td>
                <td>${env.destinatario}</td>
                <td>${env.zona}</td>
                <td>$${env.costo_envio.toFixed(2)}</td>
                <td>
                    <select onchange="cambiarEstadoEnvio('${env.guia}', this.value)">
                        <option value="PENDIENTE" ${env.estado === 'PENDIENTE' ? 'selected' : ''}>PENDIENTE</option>
                        <option value="EN_RUTA" ${env.estado === 'EN_RUTA' ? 'selected' : ''}>EN_RUTA</option>
                        <option value="ENTREGADO" ${env.estado === 'ENTREGADO' ? 'selected' : ''}>ENTREGADO</option>
                        <option value="CANCELADO" ${env.estado === 'CANCELADO' ? 'selected' : ''}>CANCELADO</option>
                    </select>
                </td>
            `;
            tbody.appendChild(tr);
        });
    } catch (_) {}
}

async function cambiarEstadoEnvio(guia, nuevoEstado) {
    const res = await fetch(`${URL_LOGISTICA}/api/envios/${guia}`, {
        method: 'PUT',
        headers: obtenerHeaders(),
        body: JSON.stringify({ estado: nuevoEstado })
    });
    const data = await res.json();

    if (!res.ok) {
        registrarLog(`PUT :8002/api/envios/${guia} -> Error ${res.status}`, data, 'error');
        return;
    }

    registrarLog(`PUT :8002/api/envios/${guia} -> Estado: ${nuevoEstado}`, data, 'ok');
    cargarEnvios();
}

// =========================================================================
// PEDIDOS (:3000)
// =========================================================================
async function cargarPedidos() {
    try {
        const res = await fetch(`${URL_ORQUESTADOR}/api/pedidos`, {
            headers: obtenerHeaders()
        });
        const data = await res.json();
        if (!res.ok) return;

        const tbody = document.getElementById('tablaPedidos');
        tbody.innerHTML = '';

        data.forEach(ped => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><strong>${ped.folio}</strong></td>
                <td>${ped.cliente_nombre}</td>
                <td>${ped.producto_nombre}</td>
                <td>${ped.cantidad}</td>
                <td><strong>$${ped.total.toFixed(2)}</strong></td>
                <td><span class="badge bg-secondary">${ped.guia_envio}</span></td>
                <td><button class="btn-danger" onclick="cancelarPedido('${ped.folio}')">Cancelar</button></td>
            `;
            tbody.appendChild(tr);
        });
    } catch (_) {}
}

async function crearPedido(e) {
    e.preventDefault();
    const payload = {
        cliente_nombre: document.getElementById('clienteNombre').value.trim(),
        cliente_email: document.getElementById('clienteEmail').value.trim(),
        direccion: document.getElementById('clienteDireccion').value.trim(),
        producto_codigo: document.getElementById('selectProducto').value,
        cantidad: parseInt(document.getElementById('cantidadPedido').value, 10),
        zona: document.getElementById('zonaEnvio').value
    };

    registrarLog('Enviando solicitud POST :3000/api/pedidos...', payload, 'info');

    try {
        const res = await fetch(`${URL_ORQUESTADOR}/api/pedidos`, {
            method: 'POST',
            headers: obtenerHeaders(),
            body: JSON.stringify(payload)
        });
        const data = await res.json();

        if (!res.ok) {
            registrarLog(`Pedido Rechazado (HTTP ${res.status})`, data, 'error');
            mostrarAlerta('alertaPedido', data.detalle || data.error, 'danger');
            return;
        }

        registrarLog('Pedido Confirmado (HTTP 201 Created)', data, 'ok');
        mostrarAlerta('alertaPedido', `¡Pedido ${data.pedido.folio} confirmado! Guía de rastreo: ${data.pedido.guia_envio}`, 'success');
        document.getElementById('resultadoCotizacion').classList.add('hidden');
        e.target.reset();
        document.getElementById('cantidadPedido').value = 1;

        await Promise.all([cargarProductos(), cargarEnvios(), cargarPedidos()]);
    } catch (err) {
        registrarLog('Error de Comunicación', 'No se pudo conectar con el servidor.', 'error');
        mostrarAlerta('alertaPedido', 'Error de conexión con el servidor.', 'danger');
    }
}

async function cancelarPedido(folio) {
    if (!confirm(`¿Cancelar el pedido ${folio}? Se devolverá el stock al inventario.`)) return;

    const res = await fetch(`${URL_ORQUESTADOR}/api/pedidos/${folio}`, {
        method: 'DELETE',
        headers: obtenerHeaders()
    });
    const data = await res.json();

    if (!res.ok) {
        registrarLog(`DELETE :3000/api/pedidos/${folio} -> Error ${res.status}`, data, 'error');
        return;
    }

    registrarLog(`Pedido ${folio} cancelado y stock repuesto`, data, 'ok');
    mostrarAlerta('alertaPedido', `Pedido ${folio} cancelado correctamente.`, 'warning');
    await Promise.all([cargarProductos(), cargarEnvios(), cargarPedidos()]);
}

// =========================================================================
// INICIALIZACIÓN
// =========================================================================
document.addEventListener('DOMContentLoaded', () => {
    // Casilla para mostrar/ocultar el panel de código JSON
    document.getElementById('checkVerCodigo').addEventListener('change', (e) => {
        const panel = document.getElementById('panelCodigo');
        if (e.target.checked) {
            panel.classList.remove('hidden');
            verificarSaludServicios();
        } else {
            panel.classList.add('hidden');
        }
    });

    document.getElementById('btnVerificarSalud').addEventListener('click', () => {
        verificarSaludServicios();
        cargarProductos();
        cargarEnvios();
        cargarPedidos();
    });

    document.getElementById('btnToggleKey').addEventListener('click', () => {
        const input = document.getElementById('apiKeyInput');
        input.type = input.type === 'password' ? 'text' : 'password';
    });

    document.getElementById('btnLimpiarConsola').addEventListener('click', () => {
        document.getElementById('consolaSOA').innerHTML = '';
    });

    document.getElementById('btnCotizar').addEventListener('click', cotizarEnvioPrevio);
    document.getElementById('formPedido').addEventListener('submit', crearPedido);
    document.getElementById('formProducto').addEventListener('submit', crearProducto);
    document.getElementById('btnRecargarPedidos').addEventListener('click', cargarPedidos);

    verificarSaludServicios();
    cargarProductos();
    cargarEnvios();
    cargarPedidos();
});