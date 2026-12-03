<?php
// api/public-forms.php - Endpoints públicos (sin sesión) para formularios de brief y encuestas NPS.
// GET  ?brief={token}                   → datos del formulario + token CSRF
// POST action=brief, token, …           → envía el brief (anti-spam: campo trampa, tiempo mínimo, límites)
// GET  ?nps={token}                     → datos de la encuesta + token CSRF
// POST action=nps, token, score, comment → registra la respuesta
require_once __DIR__ . '/../config/app.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');

function publicJson(mixed $data, int $status = 200): never
{
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function publicLogo(?string $logo): ?string
{
    $logo = trim((string)$logo);
    return ($logo !== '' && is_file(__DIR__ . '/../' . ltrim($logo, '/'))) ? '/' . ltrim($logo, '/') : null;
}

const BRIEF_MIN_SECONDS = 4;

try {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
        if (isset($_GET['brief'])) {
            $form = briefService()->publicForm((string)$_GET['brief']);
            if ($form === null) {
                publicJson(['error' => 'Este formulario no existe o ya no está disponible.'], 404);
            }
            $_SESSION['brief_started'][$form['public_token']] = time();
            publicJson([
                'csrfToken' => csrf_token(),
                'agency' => ['name' => $form['agency_name'], 'logoUrl' => publicLogo($form['agency_logo'])],
                'title' => $form['title'],
                'intro' => $form['intro'],
                'fields' => json_decode((string)$form['fields'], true) ?: [],
            ]);
        }
        if (isset($_GET['nps'])) {
            $survey = npsService()->publicSurvey((string)$_GET['nps']);
            if ($survey === null) {
                publicJson(['error' => 'Esta encuesta no existe.'], 404);
            }
            publicJson([
                'csrfToken' => csrf_token(),
                'agency' => $survey['agency_name'],
                'project' => $survey['project_name'],
                'name' => $survey['recipient_name'],
                'question' => $survey['question'] ?: \App\Service\NpsService::DEFAULT_QUESTION,
                'answered' => $survey['responded_at'] !== null,
                'expired' => $survey['responded_at'] === null && $survey['expires_at'] < date('Y-m-d H:i:s'),
            ]);
        }
        publicJson(['error' => 'Solicitud no válida.'], 400);
    }

    $raw = file_get_contents('php://input');
    if ($raw !== false && $raw !== '' && is_array($json = json_decode($raw, true))) {
        $_POST = array_merge($_POST, $json);
    }
    if (!verify_csrf((string)($_POST['csrf_token'] ?? ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '')))) {
        publicJson(['error' => 'La página caducó. Recárgala e inténtalo de nuevo.'], 403);
    }
    $ip = substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45);
    $action = (string)($_POST['action'] ?? '');

    if ($action === 'brief') {
        $token = (string)($_POST['token'] ?? '');
        $form = briefService()->publicForm($token);
        if ($form === null) {
            publicJson(['error' => 'Este formulario no existe o ya no está disponible.'], 404);
        }
        $started = (int)($_SESSION['brief_started'][$form['public_token']] ?? 0);
        // Campo trampa o envío demasiado rápido: respuesta de éxito para no dar pistas al bot, sin guardar nada.
        if (trim((string)($_POST['website'] ?? '')) !== '' || $started === 0 || time() - $started < BRIEF_MIN_SECONDS) {
            if ($started === 0) {
                publicJson(['error' => 'La página caducó. Recárgala e inténtalo de nuevo.'], 403);
            }
            publicJson(['success' => true, 'message' => (string)($form['success_message'] ?: '¡Gracias! Recibimos tu información.')]);
        }
        $message = briefService()->submit($form, $_POST, $ip, (string)($_SERVER['HTTP_USER_AGENT'] ?? ''));
        unset($_SESSION['brief_started'][$form['public_token']]);
        publicJson(['success' => true, 'message' => $message]);
    }

    if ($action === 'nps') {
        npsService()->respond((string)($_POST['token'] ?? ''), (int)($_POST['score'] ?? -1), (string)($_POST['comment'] ?? ''));
        publicJson(['success' => true]);
    }

    publicJson(['error' => 'Acción no válida.'], 400);
} catch (\App\Support\ApiException $e) {
    publicJson(['error' => $e->getMessage()], $e->status);
} catch (\DomainException $e) {
    publicJson(['error' => $e->getMessage()], 422);
}
