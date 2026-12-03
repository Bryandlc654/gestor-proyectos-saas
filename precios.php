<?php
// precios.php - Precios de Vértice ERP (/precios), prerenderizado en front/dist/precios.html.
$page = __DIR__ . '/front/dist/precios.html';
if (!is_file($page)) {
    require __DIR__ . '/not-found.php';
    renderNotFound();
    exit;
}

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: public, max-age=300');
readfile($page);
