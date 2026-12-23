<?php
declare(strict_types=1);

function e(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES, 'UTF-8');
}

function getHomeViewData(): array
{
    $apiBaseUrl = rtrim(getenv('API_BASE_URL') ?: 'http://localhost:3001', '/');

    return [
        'title' => 'WhatsApp Connection',
        'apiBaseUrl' => $apiBaseUrl,
        'whatsappApiUrl' => $apiBaseUrl . '/api/whatsapp',
    ];
}
