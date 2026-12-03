<?php
// guide.php - Guías públicas (/guias y /guias/<slug>), prerenderizadas en front/dist/guias/.
$slug = strtolower((string)($_GET['g'] ?? 'index'));
$file = preg_match('/^[a-z0-9-]{2,80}$/', $slug) ? __DIR__ . '/front/dist/guias/' . $slug . '.html' : '';

if ($file === '' || !is_file($file)) {
    require __DIR__ . '/not-found.php';
    renderNotFound();
    exit;
}

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: public, max-age=300');
readfile($file);
