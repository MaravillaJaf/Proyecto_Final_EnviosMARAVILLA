function validarApiKey(req, res, next) {
    const apiKeyRecibida = req.header('x-api-key');
    const apiKeyEsperada = process.env.API_KEY || 'rutaexpress-key-2026';

    if (!apiKeyRecibida || apiKeyRecibida !== apiKeyEsperada) {
        return res.status(401).json({
            error: 'No autorizado',
            detalle: 'La cabecera x-api-key es inválida o no fue proporcionada.'
        });
    }
    next();
}

module.exports = validarApiKey;