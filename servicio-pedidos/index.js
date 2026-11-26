require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');

const { inicializarDB, consultarTodos, consultarUno, ejecutar } = require('./database');
const validarApiKey = require('./middleware/auth');

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_KEY || 'rutaexpress-key-2026';
const INVENTARIO_URL = process.env.INVENTARIO_URL || 'http://127.0.0.1:8001';
const LOGISTICA_URL = process.env.LOGISTICA_URL || 'http://127.0.0.1:8002';

app.use(cors());
app.use(express.json());

// Manejo de errores de sintaxis en el JSON entrante
app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        return res.status(400).json({
            error: 'JSON inválido',
            detalle: 'Verifica la sintaxis del cuerpo de la petición.'
        });
    }
    next();
});

// Clientes HTTP preconfigurados para comunicarse con los microservicios Python
const clienteInventario = axios.create({
    baseURL: INVENTARIO_URL,
    timeout: 4000,
    headers: { 'x-api-key': API_KEY }
});

const clienteLogistica = axios.create({
    baseURL: LOGISTICA_URL,
    timeout: 4000,
    headers: { 'x-api-key': API_KEY }
});

// Diagnóstico de conectividad entre los 3 servicios
app.get('/api/health', async (req, res) => {
    const estadoServicios = {
        orquestador: 'ACTIVO (Puerto 3000)',
        inventario: 'DESCONECTADO',
        logistica: 'DESCONECTADO'
    };

    try {
        await clienteInventario.get('/api/health');
        estadoServicios.inventario = 'CONECTADO (Puerto 8001)';
    } catch (_) {}

    try {
        await clienteLogistica.get('/api/health');
        estadoServicios.logistica = 'CONECTADO (Puerto 8002)';
    } catch (_) {}

    res.json({
        plataforma: 'Envios MARAVILLA',
        servicios: estadoServicios
    });
});

// =========================================================================
// PROCESO DE NEGOCIO INTEGRADO DE EXTREMO A EXTREMO (ORQUESTACIÓN)
// =========================================================================
app.post('/api/pedidos', validarApiKey, async (req, res) => {
    const { cliente_nombre, cliente_email, direccion, zona, producto_codigo, cantidad } = req.body;

    // 1. Validación de datos de entrada
    if (!cliente_nombre || !cliente_email || !direccion || !zona || !producto_codigo || !cantidad) {
        return res.status(400).json({
            error: 'Datos incompletos',
            detalle: 'Se requieren: cliente_nombre, cliente_email, direccion, zona, producto_codigo y cantidad.'
        });
    }

    const zonasValidas = ['LOCAL', 'NACIONAL', 'EXPRESS'];
    const zonaNormalizada = String(zona).toUpperCase();
    if (!zonasValidas.includes(zonaNormalizada)) {
        return res.status(400).json({
            error: 'Zona inválida',
            detalle: `La zona debe ser una de: ${zonasValidas.join(', ')}.`
        });
    }

    if (!Number.isInteger(cantidad) || cantidad <= 0) {
        return res.status(400).json({
            error: 'Cantidad inválida',
            detalle: 'La cantidad debe ser un número entero mayor a 0.'
        });
    }

    const codigoNormalizado = String(producto_codigo).toUpperCase().trim();
    const folio = `PED-${Math.floor(10000 + Math.random() * 90000)}`;
    let stockDescontado = false;

    try {
        // PASO A: Consultar producto y validar disponibilidad en Servicio de Inventario
        const respProducto = await clienteInventario.get(`/api/productos/${codigoNormalizado}`);
        const producto = respProducto.data;

        if (producto.stock < cantidad) {
            return res.status(400).json({
                error: 'Stock insuficiente',
                detalle: `Solo hay ${producto.stock} unidades disponibles de '${producto.nombre}'.`
            });
        }

        const subtotal = Number((producto.precio * cantidad).toFixed(2));
        const pesoTotal = Number((producto.peso_kg * cantidad).toFixed(2));

        // PASO B: Cotizar costo de envío en Servicio de Logística
        const respCotizacion = await clienteLogistica.post('/api/envios/cotizar', {
            zona: zonaNormalizada,
            peso_total_kg: pesoTotal
        });
        const costoEnvio = respCotizacion.data.costo_envio;
        const tiempoEstimado = respCotizacion.data.tiempo_estimado;
        const total = Number((subtotal + costoEnvio).toFixed(2));

        // PASO C: Descontar existencias en Servicio de Inventario
        await clienteInventario.post(`/api/productos/${codigoNormalizado}/descontar`, {
            cantidad
        });
        stockDescontado = true;

        // PASO D: Generar guía de rastreo en Servicio de Logística
        const respEnvio = await clienteLogistica.post('/api/envios', {
            pedido_id: folio,
            destinatario: cliente_nombre.trim(),
            direccion: direccion.trim(),
            zona: zonaNormalizada,
            peso_total_kg: pesoTotal
        });
        const guiaEnvio = respEnvio.data.envio.guia;

        // PASO E: Registrar el pedido confirmado en la base de datos propia
        const fechaCreacion = new Date().toISOString().replace('T', ' ').substring(0, 19);
        ejecutar(
            `INSERT INTO pedidos (
                folio, cliente_nombre, cliente_email, direccion, zona,
                producto_codigo, producto_nombre, cantidad, subtotal,
                costo_envio, total, guia_envio, estado, fecha_creacion
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                folio,
                cliente_nombre.trim(),
                cliente_email.trim(),
                direccion.trim(),
                zonaNormalizada,
                codigoNormalizado,
                producto.nombre,
                cantidad,
                subtotal,
                costoEnvio,
                total,
                guiaEnvio,
                'CONFIRMADO',
                fechaCreacion
            ]
        );

        const pedidoCreado = consultarUno('SELECT * FROM pedidos WHERE folio = ?', [folio]);

        return res.status(201).json({
            mensaje: 'Pedido orquestado y confirmado exitosamente',
            tiempo_entrega_estimado: tiempoEstimado,
            pedido: pedidoCreado
        });

    } catch (error) {
        // COMPENSACIÓN (Rollback distribuido): si falló Logística tras descontar stock, se repone
        if (stockDescontado) {
            try {
                await clienteInventario.post(`/api/productos/${codigoNormalizado}/reponer`, {
                    cantidad
                });
                console.log(`[Compensación SOA] Stock repuesto para ${codigoNormalizado} (+${cantidad})`);
            } catch (compError) {
                console.error('[Error Crítico] Falló la compensación de stock:', compError.message);
            }
        }

        if (error.response) {
            return res.status(error.response.status).json({
                error: 'Error en servicio integrado',
                detalle: error.response.data.detail || 'Error al procesar solicitud en microservicio.'
            });
        }

        return res.status(503).json({
            error: 'Servicio temporalmente no disponible',
            detalle: 'No fue posible comunicarse con los servicios de Inventario o Logística.'
        });
    }
});

// =========================================================================
// OPERACIONES CRUD DE PEDIDOS
// =========================================================================

// Listar todos los pedidos
app.get('/api/pedidos', validarApiKey, (req, res) => {
    const pedidos = consultarTodos('SELECT * FROM pedidos ORDER BY id DESC');
    res.json(pedidos);
});

// Consultar un pedido por folio y sincronizar su estado en vivo desde Logística
app.get('/api/pedidos/:folio', validarApiKey, async (req, res) => {
    const folio = req.params.folio.toUpperCase();
    const pedido = consultarUno('SELECT * FROM pedidos WHERE folio = ?', [folio]);

    if (!pedido) {
        return res.status(404).json({
            error: 'Pedido no encontrado',
            detalle: `No existe ningún pedido con el folio '${folio}'.`
        });
    }

    let estadoLogistica = 'NO_DISPONIBLE';
    try {
        const respGuia = await clienteLogistica.get(`/api/envios/${pedido.guia_envio}`);
        estadoLogistica = respGuia.data.estado;
    } catch (_) {}

    res.json({
        ...pedido,
        estado_envio_actual: estadoLogistica
    });
});

// Actualizar estado de un pedido
app.put('/api/pedidos/:folio', validarApiKey, (req, res) => {
    const folio = req.params.folio.toUpperCase();
    const { estado } = req.body;
    const estadosPermitidos = ['CONFIRMADO', 'EN_PROCESO', 'COMPLETADO', 'CANCELADO'];

    if (!estado || !estadosPermitidos.includes(estado.toUpperCase())) {
        return res.status(400).json({
            error: 'Estado inválido',
            detalle: `El estado debe ser uno de: ${estadosPermitidos.join(', ')}.`
        });
    }

    const pedido = consultarUno('SELECT * FROM pedidos WHERE folio = ?', [folio]);
    if (!pedido) {
        return res.status(404).json({ error: 'Pedido no encontrado' });
    }

    ejecutar('UPDATE pedidos SET estado = ? WHERE folio = ?', [estado.toUpperCase(), folio]);
    const actualizado = consultarUno('SELECT * FROM pedidos WHERE folio = ?', [folio]);
    res.json({ mensaje: 'Estado del pedido actualizado', pedido: actualizado });
});

// Cancelar y eliminar un pedido (repone inventario y cancela guía en Logística)
app.delete('/api/pedidos/:folio', validarApiKey, async (req, res) => {
    const folio = req.params.folio.toUpperCase();
    const pedido = consultarUno('SELECT * FROM pedidos WHERE folio = ?', [folio]);

    if (!pedido) {
        return res.status(404).json({ error: 'Pedido no encontrado' });
    }

    try {
        await clienteInventario.post(`/api/productos/${pedido.producto_codigo}/reponer`, {
            cantidad: pedido.cantidad
        });
    } catch (_) {}

    try {
        await clienteLogistica.put(`/api/envios/${pedido.guia_envio}`, {
            estado: 'CANCELADO'
        });
    } catch (_) {}

    ejecutar('DELETE FROM pedidos WHERE folio = ?', [folio]);
    res.json({
        mensaje: `Pedido '${folio}' eliminado. Se repusieron ${pedido.cantidad} unidades de ${pedido.producto_codigo} al inventario.`
    });
});

// Arranque del servidor tras inicializar SQLite
inicializarDB().then(() => {
    app.listen(PORT, () => {
        console.log(`========================================================`);
        console.log(` Envios MARAVILLA activo en http://localhost:${PORT}`);
        console.log(`========================================================`);
    });
}).catch((err) => {
    console.error('Error al inicializar la base de datos:', err);
});