# Envíos Maravilla SOA — Plataforma Integrada de Pedidos, Inventario y Logística

Proyecto integrador de la asignatura **Cómputo Orientado a Servicios (SOA)**. Implementa una arquitectura distribuida y políglota (Python + FastAPI y Node.js + Express) donde tres microservicios independientes colaboran mediante contratos **REST/JSON** para automatizar la gestión de pedidos, validación de inventario, cotización de tarifas y rastreo de entregas.

---

## Arquitectura del Sistema

| Componente | Tecnología | Puerto | Base de Datos | Responsabilidad |
| :--- | :--- | :---: | :--- | :--- |
| **Servicio Catálogo e Inventario** | Python + FastAPI | `8001` | `inventario.db` | CRUD completo de productos, validación de existencias, descuento y reposición de stock. |
| **Servicio Logística y Entregas** | Python + FastAPI | `8002` | `logistica.db` | Cotización de tarifas por zona y peso, emisión de guías (`GUIA-XXXXX`) y seguimiento de estados. |
| **Orquestador de Pedidos** | Node.js + Express | `3000` | `pedidos.db` | Coordina el flujo de extremo a extremo, valida reglas de negocio y ejecuta compensación (rollback) ante fallos. |
| **Cliente Web Integrador** | HTML5 + Bootstrap 5 + JS | N/A | N/A | Interfaz gráfica para registrar productos, crear pedidos y monitorear peticiones HTTP/JSON en tiempo real. |

---

## Estructura del Proyecto

```text
Proyecto_Final/
├── .gitignore
├── README.md
├── servicio-inventario/          # Microservicio 1 (Python FastAPI - :8001)
│   ├── .env.example
│   ├── requirements.txt
│   ├── database.py
│   ├── models.py
│   └── main.py
├── servicio-logistica/           # Microservicio 2 (Python FastAPI - :8002)
│   ├── .env.example
│   ├── requirements.txt
│   ├── database.py
│   ├── models.py
│   └── main.py
├── servicio-pedidos/             # Microservicio 3 Orquestador (Node.js Express - :3000)
│   ├── .env.example
│   ├── package.json
│   ├── database.js
│   ├── middleware/
│   │   └── auth.js
│   └── index.js
├── cliente-web/                  # Aplicación Cliente Web
│   ├── index.html
│   ├── styles.css
│   └── app.js
└── pruebas/                      # Colección de pruebas Postman
    └── Envios_Maravilla_SOA.postman_collection.json