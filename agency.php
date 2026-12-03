<?php
// agency.php - Acceso público de agencia en React.
require_once __DIR__ . '/config/app.php';

if (isLoggedIn()) {
    header('Location: /app/dashboard');
    exit;
}

$slug = trim((string)($_GET['slug'] ?? ''));

// Un slug que no es de ninguna agencia es una URL inexistente: 404 real, no redirección al login
// (si no, cualquier ruta inventada respondería 302 y Google la trataría como "soft 404").
if ($slug !== '') {
    try {
        $exists = agencyRepository()->findBySlug(strtolower($slug)) !== null;
    } catch (Throwable $e) {
        $exists = true; // Si la base de datos falla, se mantiene el comportamiento anterior.
    }
    if (!$exists) {
        require __DIR__ . '/not-found.php';
        renderNotFound();
        exit;
    }
}

header('Location: /app/login' . ($slug !== '' ? '?agency=' . rawurlencode($slug) : ''));
exit;
