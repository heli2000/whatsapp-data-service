<?php
declare(strict_types=1);

require __DIR__ . '/../php/app.php';

$view = getHomeViewData();

require __DIR__ . '/../php/views/home.php';
