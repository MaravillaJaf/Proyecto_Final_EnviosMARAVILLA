const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const DB_PATH = path.join(__dirname, process.env.DB_FILE || 'pedidos.db');
let db = null;

async function inicializarDB() {
    const SQL = await initSqlJs();

    if (fs.existsSync(DB_PATH)) {
        const buffer = fs.readFileSync(DB_PATH);
        db = new SQL.Database(buffer);
    } else {
        db = new SQL.Database();
    }

    db.run(`
        CREATE TABLE IF NOT EXISTS pedidos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            folio TEXT UNIQUE NOT NULL,
            cliente_nombre TEXT NOT NULL,
            cliente_email TEXT NOT NULL,
            direccion TEXT NOT NULL,
            zona TEXT NOT NULL,
            producto_codigo TEXT NOT NULL,
            producto_nombre TEXT NOT NULL,
            cantidad INTEGER NOT NULL,
            subtotal REAL NOT NULL,
            costo_envio REAL NOT NULL,
            total REAL NOT NULL,
            guia_envio TEXT NOT NULL,
            estado TEXT NOT NULL,
            fecha_creacion TEXT NOT NULL
        )
    `);

    guardarEnDisco();
}

function guardarEnDisco() {
    if (!db) return;
    const data = db.export();
    fs.writeFileSync(DB_PATH, Buffer.from(data));
}

function consultarTodos(sql, params = []) {
    const stmt = db.prepare(sql);
    if (params && params.length > 0) {
        stmt.bind(params);
    }
    const resultados = [];
    while (stmt.step()) {
        resultados.push(stmt.getAsObject());
    }
    stmt.free();
    return resultados;
}

function consultarUno(sql, params = []) {
    const filas = consultarTodos(sql, params);
    return filas.length > 0 ? filas[0] : null;
}

function ejecutar(sql, params = []) {
    db.run(sql, params);
    guardarEnDisco();
}

module.exports = {
    inicializarDB,
    consultarTodos,
    consultarUno,
    ejecutar
};