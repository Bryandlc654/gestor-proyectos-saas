<?php
// not-found.php - Página 404 pública. La usan solution.php, compare.php, agency.php y el ErrorDocument de .htaccess.
// Devuelve un 404 real (no una redirección) para que los buscadores no indexen URLs inexistentes.
if (!function_exists('renderNotFound')) {
    function renderNotFound(): void
    {
        http_response_code(404);
        header('Content-Type: text/html; charset=utf-8');
        header('Cache-Control: no-cache');
        $links = [
            '/' => 'Vértice ERP: sistema ERP para empresas',
            '/soluciones/facturacion-electronica-sunat' => 'Facturación electrónica SUNAT',
            '/soluciones/software-de-inventario' => 'Inventario y kardex',
            '/soluciones/compras-y-cuentas-por-pagar' => 'Compras y cuentas por pagar',
            '/software-para-agencias' => 'Software para agencias',
        ];
        ?><!doctype html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, follow" />
  <title>Página no encontrada | Vértice ERP</title>
  <link rel="icon" type="image/png" href="/front/dist/favicon.png" />
  <style>
    :root { color-scheme: light; }
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px 16px; box-sizing: border-box;
           font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; color: #0f172a; }
    main { max-width: 520px; width: 100%; }
    .code { font: 600 13px/1 ui-monospace, monospace; letter-spacing: .2em; color: #1573ff; }
    h1 { font-size: 32px; line-height: 1.15; margin: 12px 0 8px; color: #072a5b; }
    p { color: #64748b; line-height: 1.6; margin: 0 0 24px; }
    ul { list-style: none; padding: 0; margin: 0 0 28px; display: grid; gap: 8px; }
    a { color: #072a5b; font-weight: 600; text-decoration: none; }
    li a { display: block; padding: 12px 16px; border: 1px solid #e2e8f0; border-radius: 14px; background: #fff; }
    li a:hover { border-color: #1573ff; color: #1573ff; }
    .home { display: inline-block; padding: 12px 22px; border-radius: 999px; background: #072a5b; color: #fff; }
  </style>
</head>
<body>
  <main>
    <p class="code">ERROR 404</p>
    <h1>No encontramos esta página</h1>
    <p>Puede que el enlace esté mal escrito o que la página ya no exista. Estas te pueden servir:</p>
    <ul>
<?php foreach ($links as $href => $label): ?>
      <li><a href="<?= htmlspecialchars($href, ENT_QUOTES) ?>"><?= htmlspecialchars($label, ENT_QUOTES) ?></a></li>
<?php endforeach; ?>
    </ul>
    <a class="home" href="/">Ir al inicio</a>
  </main>
</body>
</html>
<?php
    }
}

// Acceso directo (ErrorDocument 404 o /not-found).
if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    renderNotFound();
}
