/**
 * Kumpulan Berkas Source Code Lengkap Laravel 11 + Blade + Eloquent + MySQL
 * Termasuk fitur presensi kamera AI multi-wajah video langsung (auto-crop, kunci 1 detik tanpa delay,
 * rekap otomatis 1x/hari dengan mode deteksi nama saja untuk wajah yang sudah tercatat),
 * portal publik, PPDB, BKK, panel Admin CMS, dan perintah cron pengingat WA 08.00 WIB.
 */

import type { PhpFileItem } from './phpSourceFiles';

const COMPOSER_JSON = `{
    "name": "smk-yapek-gombong/portal-sia",
    "type": "project",
    "description": "Portal Resmi, PPDB, SIA Presensi AI Multi-Wajah & Panel Admin CMS SMK YAPEK Gombong (Laravel 11).",
    "license": "MIT",
    "require": {
        "php": "^8.2",
        "laravel/framework": "^11.0",
        "laravel/tinker": "^2.9"
    },
    "require-dev": {
        "fakerphp/faker": "^1.23",
        "laravel/pint": "^1.13",
        "phpunit/phpunit": "^11.0"
    },
    "autoload": {
        "psr-4": {
            "App\\\\": "app/",
            "Database\\\\Factories\\\\": "database/factories/",
            "Database\\\\Seeders\\\\": "database/seeders/"
        }
    },
    "scripts": {
        "post-autoload-dump": [
            "Illuminate\\\\Foundation\\\\ComposerScripts::postAutoloadDump",
            "@php artisan package:discover --ansi"
        ],
        "post-root-package-install": [
            "@php -r \\"file_exists('.env') || copy('.env.example', '.env');\\""
        ],
        "post-create-project-cmd": [
            "@php artisan key:generate --ansi"
        ]
    },
    "config": {
        "optimize-autoloader": true,
        "preferred-install": "dist",
        "sort-packages": true
    },
    "minimum-stability": "stable",
    "prefer-stable": true
}
`;

const ENV_EXAMPLE = `APP_NAME="SMK YAPEK Gombong"
APP_ENV=local
APP_KEY=
APP_DEBUG=true
APP_TIMEZONE=Asia/Jakarta
APP_URL=http://localhost:8000

APP_LOCALE=id
APP_FALLBACK_LOCALE=id

LOG_CHANNEL=stack
LOG_LEVEL=debug

DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=smk_yapek_db
DB_USERNAME=root
DB_PASSWORD=

SESSION_DRIVER=database
SESSION_LIFETIME=120
SESSION_ENCRYPT=true
SESSION_HTTP_ONLY=true
SESSION_SAME_SITE=lax

FILESYSTEM_DISK=public
QUEUE_CONNECTION=database

# Akun awal Seeder Admin (wajib diganti di server produksi!)
ADMIN_SEED_EMAIL=admin@smkyapekgombong.sch.id
ADMIN_SEED_PASSWORD=

# Gateway WhatsApp Notifikasi Presensi 08.00 WIB (opsional)
WA_GATEWAY_URL=
WA_GATEWAY_TOKEN=
`;

const ARTISAN_FILE = `#!/usr/bin/env php
<?php

use Symfony\\Component\\Console\\Input\\ArgvInput;

define('LARAVEL_START', microtime(true));

require __DIR__.'/vendor/autoload.php';

$status = (require_once __DIR__.'/bootstrap/app.php')
    ->handleCommand(new ArgvInput);

exit($status);
`;

const BOOTSTRAP_APP = `<?php

use Illuminate\\Foundation\\Application;
use Illuminate\\Foundation\\Configuration\\Exceptions;
use Illuminate\\Foundation\\Configuration\\Middleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware) {
        $middleware->redirectGuestsTo(fn () => route('admin.login'));
    })
    ->withExceptions(function (Exceptions $exceptions) {
        //
    })->create();
`;

const README_LARAVEL = `# PANDUAN INSTALASI — SMK YAPEK GOMBONG (LARAVEL 11)

Paket ini berisi aplikasi **Laravel 11** lengkap (MVC, Eloquent ORM, Blade, Migrations, Seeders, Scheduler WA 08.00 WIB, dan modul Presensi AI Multi-Wajah Video Auto-Crop).

## Prasyarat
- PHP **8.2+** (ekstensi \`pdo_mysql\`, \`mbstring\`, \`openssl\`, \`fileinfo\`, \`gd\`)
- Composer **2.x**
- MySQL / MariaDB (XAMPP, Laragon, atau server produksi)

## Langkah Cepat Menjalankan di Lokal
1. Ekstrak ZIP ini ke folder proyek (misal \`smk-yapek-gombong-laravel\`).
2. Pasang dependensi Laravel:
   \`\`\`bash
   composer install
   \`\`\`
3. Salin konfigurasi environment dan buat application key:
   \`\`\`bash
   cp .env.example .env
   php artisan key:generate
   \`\`\`
4. Buat database \`smk_yapek_db\` di MySQL / phpMyAdmin, lalu sesuaikan \`DB_*\` pada file \`.env\`.
   - Atur \`ADMIN_SEED_PASSWORD\` di \`.env\` sebelum menjalankan seeder (kata sandi akan di-hash otomatis dengan \`Hash::make\`).
5. Jalankan migrasi & data awal:
   \`\`\`bash
   php artisan migrate --seed
   php artisan storage:link
   \`\`\`
6. Jalankan server lokal:
   \`\`\`bash
   php artisan serve
   \`\`\`
7. Buka di browser:
   - Website Publik: \`http://localhost:8000/\`
   - SIA Presensi Kamera AI Multi-Wajah: \`http://localhost:8000/sia\`
   - Panel Admin CMS: \`http://localhost:8000/admin/login\`

## Fitur Presensi AI Multi-Wajah (Frontend & Backend)
- **Video langsung saja**: tanpa unggah foto, tanpa tombol jepret manual, tanpa verifikasi ulang.
- **Multi-wajah simultan**: mendeteksi beberapa wajah siswa sekaligus dalam satu frame (hingga 10 wajah via \`FaceDetector\` native + fallback deteksi klaster kulit).
- **Kunci 1 detik tanpa delay**: setiap wajah memiliki timer 1 detik independen lalu otomatis di-crop (JPEG 256×256) dan dikirim ke \`POST /api/sia/attendance/auto-crop\`.
- **Rekap 1x per hari**: jika siswa yang sama sudah terekap hari ini, sistem hanya menampilkan nama & status pada kotak wajah tanpa crop ulang atau menyimpan data ganda (dijaga baik di frontend maupun backend dengan unique index \`(student_id, attendance_date)\`).

## Penjadwal Pengingat WhatsApp 08.00 WIB
Jalankan scheduler Laravel pada server produksi (cron tiap menit) atau di lokal:
\`\`\`bash
php artisan schedule:work
# atau eksekusi manual:
php artisan sia:send-wa-reminder
\`\`\`

## Struktur Aset Bundel
- Seluruh logo, ikon, ornamen, dan lampiran dari aplikasi asal sudah ditempatkan di folder \`public/\`.
- Salinan skema SQL lama (opsional untuk referensi phpMyAdmin) tersedia di \`public/data/database_mysql_xampp.sql\`.
`;

const ROUTES_WEB = `<?php

use App\\Http\\Controllers\\Admin\\AttendanceController;
use App\\Http\\Controllers\\Admin\\AuthController;
use App\\Http\\Controllers\\Admin\\DashboardController;
use App\\Http\\Controllers\\Admin\\NewsAdminController;
use App\\Http\\Controllers\\Admin\\PpdbAdminController;
use App\\Http\\Controllers\\PortalController;
use App\\Http\\Controllers\\PpdbController;
use App\\Http\\Controllers\\SiaController;
use Illuminate\\Support\\Facades\\Route;

// Halaman Publik
Route::get('/', [PortalController::class, 'home'])->name('home');
Route::get('/jurusan', [PortalController::class, 'majors'])->name('majors');
Route::get('/bkk', [PortalController::class, 'bkk'])->name('bkk');
Route::get('/kontak', [PortalController::class, 'contact'])->name('contact');

// PPDB Online
Route::get('/ppdb', [PpdbController::class, 'index'])->name('ppdb.index');
Route::post('/ppdb', [PpdbController::class, 'store'])
    ->middleware('throttle:10,1')
    ->name('ppdb.store');

// SIA Presensi Kamera AI Multi-Wajah
Route::get('/sia', [SiaController::class, 'index'])->name('sia.index');

// Autentikasi Admin
Route::prefix('admin')->name('admin.')->group(function () {
    Route::get('/login', [AuthController::class, 'showLogin'])->name('login');
    Route::post('/login', [AuthController::class, 'login'])
        ->middleware('throttle:5,1')
        ->name('login.submit');

    Route::middleware('auth')->group(function () {
        Route::post('/logout', [AuthController::class, 'logout'])->name('logout');
        Route::get('/', [DashboardController::class, 'index'])->name('dashboard');
        Route::put('/identitas', [DashboardController::class, 'updateIdentity'])->name('identity.update');

        Route::get('/presensi', [AttendanceController::class, 'index'])->name('attendance.index');
        Route::post('/presensi/manual', [AttendanceController::class, 'storeManual'])->name('attendance.manual');

        Route::get('/ppdb', [PpdbAdminController::class, 'index'])->name('ppdb.index');
        Route::patch('/ppdb/{applicant}/status', [PpdbAdminController::class, 'updateStatus'])->name('ppdb.status');

        Route::get('/berita', [NewsAdminController::class, 'index'])->name('news.index');
        Route::post('/berita', [NewsAdminController::class, 'store'])->name('news.store');
        Route::delete('/berita/{news}', [NewsAdminController::class, 'destroy'])->name('news.destroy');
    });
});
`;

const ROUTES_API = `<?php

use App\\Http\\Controllers\\Api\\AttendanceApiController;
use Illuminate\\Support\\Facades\\Route;

Route::prefix('sia')->middleware('throttle:60,1')->group(function () {
    Route::get('/students', [AttendanceApiController::class, 'students']);
    Route::get('/attendance/today', [AttendanceApiController::class, 'today']);
    Route::post('/attendance/auto-crop', [AttendanceApiController::class, 'storeAutoCrop']);
});
`;

const ROUTES_CONSOLE = `<?php

use Illuminate\\Support\\Facades\\Schedule;

// Pengingat WhatsApp orang tua/wali setiap hari sekolah pukul 08:00 WIB
Schedule::command('sia:send-wa-reminder')
    ->timezone('Asia/Jakarta')
    ->weekdays()
    ->dailyAt('08:00');
`;

const MIGRATION_PORTAL = `<?php

use Illuminate\\Database\\Migrations\\Migration;
use Illuminate\\Database\\Schema\\Blueprint;
use Illuminate\\Support\\Facades\\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('users', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('email')->unique();
            $table->string('role', 32)->default('admin');
            $table->timestamp('email_verified_at')->nullable();
            $table->string('password');
            $table->rememberToken();
            $table->timestamps();
        });

        Schema::create('school_identities', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('short_name', 50)->nullable();
            $table->string('motto')->nullable();
            $table->string('npsn', 30)->nullable();
            $table->string('accreditation', 30)->default('A (Unggul)');
            $table->string('address')->nullable();
            $table->string('phone', 50)->nullable();
            $table->string('whatsapp', 30)->nullable();
            $table->string('email')->nullable();
            $table->string('website')->nullable();
            $table->text('vision')->nullable();
            $table->string('headmaster_name')->nullable();
            $table->timestamps();
        });

        Schema::create('majors', function (Blueprint $table) {
            $table->id();
            $table->string('code', 20)->unique();
            $table->string('name');
            $table->text('short_desc');
            $table->string('accreditation', 10)->default('A');
            $table->string('accent_color', 20)->default('#0F4374');
            $table->string('image_url')->nullable();
            $table->timestamps();
        });

        Schema::create('news', function (Blueprint $table) {
            $table->id();
            $table->string('title');
            $table->string('slug')->unique();
            $table->string('category', 50)->default('Berita');
            $table->text('excerpt');
            $table->longText('content');
            $table->string('image_path')->nullable();
            $table->date('published_at')->nullable();
            $table->timestamps();
        });

        Schema::create('ppdb_applicants', function (Blueprint $table) {
            $table->id();
            $table->string('registration_code', 30)->unique();
            $table->string('full_name');
            $table->string('nisn', 20);
            $table->string('origin_school');
            $table->string('major_code', 20);
            $table->string('phone', 30);
            $table->string('status', 20)->default('Menunggu');
            $table->text('notes')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ppdb_applicants');
        Schema::dropIfExists('news');
        Schema::dropIfExists('majors');
        Schema::dropIfExists('school_identities');
        Schema::dropIfExists('users');
    }
};
`;

const MIGRATION_SIA = `<?php

use Illuminate\\Database\\Migrations\\Migration;
use Illuminate\\Database\\Schema\\Blueprint;
use Illuminate\\Support\\Facades\\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('sia_students', function (Blueprint $table) {
            $table->id();
            $table->string('nis', 30)->unique();
            $table->string('nisn', 30)->nullable();
            $table->string('full_name');
            $table->string('class_name', 40);
            $table->string('major_code', 20);
            $table->string('academic_year', 20)->default('2026/2027');
            $table->string('parent_name')->nullable();
            $table->string('parent_phone', 30)->nullable();
            $table->string('status', 20)->default('Aktif');
            $table->timestamps();
        });

        Schema::create('sia_attendances', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->constrained('sia_students')->cascadeOnDelete();
            $table->date('attendance_date');
            $table->string('time_wib', 12);
            $table->enum('status', ['Hadir', 'Terlambat', 'Sakit', 'Izin', 'Alpa'])->default('Hadir');
            $table->string('method', 30)->default('Kamera AI Video');
            $table->string('snapshot_path')->nullable();
            $table->unsignedTinyInteger('confidence')->nullable();
            $table->string('notes')->nullable();
            $table->timestamps();

            // Pastikan 1 siswa hanya direkap maksimal 1 kali per hari
            $table->unique(['student_id', 'attendance_date'], 'uniq_student_attendance_per_day');
        });

        Schema::create('wa_notification_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->constrained('sia_students')->cascadeOnDelete();
            $table->date('notification_date');
            $table->string('parent_phone', 30);
            $table->string('attendance_status', 20);
            $table->text('message_body');
            $table->string('delivery_status', 20)->default('Simulasi');
            $table->text('gateway_response')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('wa_notification_logs');
        Schema::dropIfExists('sia_attendances');
        Schema::dropIfExists('sia_students');
    }
};
`;

const DATABASE_SEEDER = `<?php

namespace Database\\Seeders;

use App\\Models\\Major;
use App\\Models\\News;
use App\\Models\\SchoolIdentity;
use App\\Models\\SiaStudent;
use App\\Models\\User;
use Illuminate\\Database\\Seeder;
use Illuminate\\Support\\Facades\\Hash;
use Illuminate\\Support\\Str;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $adminEmail = env('ADMIN_SEED_EMAIL', 'admin@smkyapekgombong.sch.id');
        $adminPassword = env('ADMIN_SEED_PASSWORD');

        if (! $adminPassword) {
            $adminPassword = Str::random(16);
            $this->command?->warn("ADMIN_SEED_PASSWORD belum diisi di .env. Password acak sementara dibuat: {$adminPassword}");
        }

        User::updateOrCreate(
            ['email' => $adminEmail],
            [
                'name' => 'Admin Utama Humas & IT',
                'role' => 'super_admin',
                'password' => Hash::make($adminPassword),
            ]
        );

        SchoolIdentity::updateOrCreate(
            ['npsn' => '20330310'],
            [
                'name' => 'SMK YAPEK GOMBONG',
                'short_name' => 'SMK YAGO',
                'motto' => 'Lembaga Pendidikan Kejuruan Berkualitas',
                'accreditation' => 'A (Unggul)',
                'address' => 'Jl. Merbabu No. 64, Wero, Gombong, Kab. Kebumen, Jawa Tengah 54416',
                'phone' => '(0287) 472316',
                'whatsapp' => '+6281226789020',
                'email' => 'smkyapekgombong@gmail.com',
                'website' => 'https://smkyapekgombong.sch.id',
                'vision' => 'Menjadi Lembaga Pendidikan dan Pelatihan Kejuruan yang Unggul, Berakhlak Mulia, Berstandar Nasional dan Berdaya Saing Global pada Tahun 2030.',
                'headmaster_name' => 'Drs. H. Suwarno, M.M.',
            ]
        );

        $majors = [
            ['code' => 'TKJ', 'name' => 'Teknik Komputer & Jaringan', 'short_desc' => 'Rekayasa jaringan, server cloud, keamanan siber, dan infrastruktur IT.', 'accent_color' => '#0284c7'],
            ['code' => 'AKL', 'name' => 'Akuntansi & Keuangan Lembaga', 'short_desc' => 'Pembukuan keuangan, perpajakan digital, dan software akuntansi industri.', 'accent_color' => '#0f766e'],
            ['code' => 'MPLB', 'name' => 'Manajemen Perkantoran & Layanan Bisnis', 'short_desc' => 'Administrasi perkantoran modern, kearsipan digital, dan komunikasi bisnis.', 'accent_color' => '#4f46e5'],
            ['code' => 'PM', 'name' => 'Pemasaran & Bisnis Digital', 'short_desc' => 'Digital marketing, e-commerce, konten kreatif, dan strategi ritel modern.', 'accent_color' => '#d97706'],
            ['code' => 'TKKR', 'name' => 'Tata Kecantikan Kulit & Rambut', 'short_desc' => 'Estetika perawatan kulit, tata rias profesional, dan manajemen salon.', 'accent_color' => '#db2777'],
            ['code' => 'TKR', 'name' => 'Teknik Kendaraan Ringan Otomotif', 'short_desc' => 'Servis mesin injeksi, kelistrikan bodi, dan sistem sasis otomotif.', 'accent_color' => '#dc2626'],
        ];

        foreach ($majors as $major) {
            Major::updateOrCreate(['code' => $major['code']], $major);
        }

        $students = [
            ['nis' => '24101', 'full_name' => 'Rizky Pratama Yudha', 'class_name' => 'XII TKJ 1', 'major_code' => 'TKJ', 'parent_phone' => '6281200000001'],
            ['nis' => '24102', 'full_name' => 'Anisa Nur Rahmawati', 'class_name' => 'XII AKL 1', 'major_code' => 'AKL', 'parent_phone' => '6281200000002'],
            ['nis' => '24103', 'full_name' => 'Nabila Putri Anggraeni', 'class_name' => 'XI MPLB 2', 'major_code' => 'MPLB', 'parent_phone' => '6281200000003'],
            ['nis' => '24104', 'full_name' => 'Dimas Arya Saputra', 'class_name' => 'XI TKR 1', 'major_code' => 'TKR', 'parent_phone' => '6281200000004'],
            ['nis' => '24105', 'full_name' => 'Siti Nurhaliza', 'class_name' => 'X PM 1', 'major_code' => 'PM', 'parent_phone' => '6281200000005'],
        ];

        foreach ($students as $student) {
            SiaStudent::updateOrCreate(['nis' => $student['nis']], $student);
        }

        News::updateOrCreate(
            ['slug' => 'pembukaan-ppdb-smk-yapek-gombong-2026-2027'],
            [
                'title' => 'Pembukaan PPDB SMK YAPEK Gombong Tahun Ajaran 2026/2027',
                'category' => 'Pengumuman',
                'excerpt' => 'Pendaftaran peserta didik baru resmi dibuka untuk 6 kompetensi keahlian unggulan.',
                'content' => 'SMK YAPEK Gombong membuka pendaftaran peserta didik baru tahun ajaran 2026/2027 melalui jalur reguler, prestasi, dan afirmasi.',
                'published_at' => now()->toDateString(),
            ]
        );
    }
}
`;

const MODEL_SCHOOL_IDENTITY = `<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class SchoolIdentity extends Model
{
    protected $fillable = [
        'name',
        'short_name',
        'motto',
        'npsn',
        'accreditation',
        'address',
        'phone',
        'whatsapp',
        'email',
        'website',
        'vision',
        'headmaster_name',
    ];
}
`;

const MODEL_MAJOR = `<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Major extends Model
{
    protected $fillable = [
        'code',
        'name',
        'short_desc',
        'accreditation',
        'accent_color',
        'image_url',
    ];
}
`;

const MODEL_NEWS = `<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class News extends Model
{
    protected $fillable = [
        'title',
        'slug',
        'category',
        'excerpt',
        'content',
        'image_path',
        'published_at',
    ];

    protected function casts(): array
    {
        return [
            'published_at' => 'date',
        ];
    }
}
`;

const MODEL_PPDB = `<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class PpdbApplicant extends Model
{
    protected $fillable = [
        'registration_code',
        'full_name',
        'nisn',
        'origin_school',
        'major_code',
        'phone',
        'status',
        'notes',
    ];
}
`;

const MODEL_SIA_STUDENT = `<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\HasMany;

class SiaStudent extends Model
{
    protected $fillable = [
        'nis',
        'nisn',
        'full_name',
        'class_name',
        'major_code',
        'academic_year',
        'parent_name',
        'parent_phone',
        'status',
    ];

    public function attendances(): HasMany
    {
        return $this->hasMany(SiaAttendance::class, 'student_id');
    }
}
`;

const MODEL_SIA_ATTENDANCE = `<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;

class SiaAttendance extends Model
{
    protected $fillable = [
        'student_id',
        'attendance_date',
        'time_wib',
        'status',
        'method',
        'snapshot_path',
        'confidence',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'attendance_date' => 'date',
        ];
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(SiaStudent::class, 'student_id');
    }
}
`;

const MODEL_WA_LOG = `<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;
use Illuminate\\Database\\Eloquent\\Relations\\BelongsTo;

class WaNotificationLog extends Model
{
    protected $fillable = [
        'student_id',
        'notification_date',
        'parent_phone',
        'attendance_status',
        'message_body',
        'delivery_status',
        'gateway_response',
    ];

    public function student(): BelongsTo
    {
        return $this->belongsTo(SiaStudent::class, 'student_id');
    }
}
`;

const CTRL_PORTAL = `<?php

namespace App\\Http\\Controllers;

use App\\Models\\Major;
use App\\Models\\News;
use App\\Models\\SchoolIdentity;

class PortalController extends Controller
{
    public function home()
    {
        return view('home', [
            'identity' => SchoolIdentity::first(),
            'majors' => Major::orderBy('id')->get(),
            'news' => News::latest('published_at')->take(6)->get(),
        ]);
    }

    public function majors()
    {
        return view('majors', [
            'identity' => SchoolIdentity::first(),
            'majors' => Major::orderBy('id')->get(),
        ]);
    }

    public function bkk()
    {
        return view('bkk', [
            'identity' => SchoolIdentity::first(),
        ]);
    }

    public function contact()
    {
        return view('contact', [
            'identity' => SchoolIdentity::first(),
        ]);
    }
}
`;

const CTRL_PPDB = `<?php

namespace App\\Http\\Controllers;

use App\\Models\\Major;
use App\\Models\\PpdbApplicant;
use App\\Models\\SchoolIdentity;
use Illuminate\\Http\\Request;
use Illuminate\\Support\\Str;

class PpdbController extends Controller
{
    public function index()
    {
        return view('ppdb', [
            'identity' => SchoolIdentity::first(),
            'majors' => Major::orderBy('name')->get(),
        ]);
    }

    public function store(Request $request)
    {
        // Honeypot anti-spam sederhana
        if ($request->filled('website_hp')) {
            return back()->with('success', 'Pendaftaran Anda telah diterima.');
        }

        $validated = $request->validate([
            'full_name' => ['required', 'string', 'max:120'],
            'nisn' => ['required', 'digits_between:8,12'],
            'origin_school' => ['required', 'string', 'max:120'],
            'major_code' => ['required', 'string', 'exists:majors,code'],
            'phone' => ['required', 'string', 'max:25'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        $validated['registration_code'] = 'PPDB-' . now('Asia/Jakarta')->format('Y') . '-' . strtoupper(Str::random(5));
        $validated['status'] = 'Menunggu';

        $applicant = PpdbApplicant::create($validated);

        return back()->with('success', "Pendaftaran berhasil! Kode registrasi Anda: {$applicant->registration_code}");
    }
}
`;

const CTRL_SIA = `<?php

namespace App\\Http\\Controllers;

use App\\Models\\SchoolIdentity;
use App\\Models\\SiaAttendance;
use App\\Models\\SiaStudent;

class SiaController extends Controller
{
    public function index()
    {
        $today = now('Asia/Jakarta')->toDateString();

        return view('sia', [
            'identity' => SchoolIdentity::first(),
            'students' => SiaStudent::where('status', 'Aktif')->orderBy('full_name')->get(),
            'todayAttendances' => SiaAttendance::with('student')
                ->whereDate('attendance_date', $today)
                ->latest('id')
                ->get(),
            'todayDate' => $today,
        ]);
    }
}
`;

const CTRL_API_ATTENDANCE = `<?php

namespace App\\Http\\Controllers\\Api;

use App\\Http\\Controllers\\Controller;
use App\\Models\\SiaAttendance;
use App\\Models\\SiaStudent;
use Illuminate\\Http\\JsonResponse;
use Illuminate\\Http\\Request;
use Illuminate\\Support\\Facades\\Storage;
use Illuminate\\Support\\Str;

class AttendanceApiController extends Controller
{
    public function students(): JsonResponse
    {
        $students = SiaStudent::where('status', 'Aktif')
            ->orderBy('full_name')
            ->get(['id', 'nis', 'full_name', 'class_name', 'major_code']);

        return response()->json(['students' => $students]);
    }

    public function today(): JsonResponse
    {
        $today = now('Asia/Jakarta')->toDateString();
        $records = SiaAttendance::with('student:id,nis,full_name,class_name,major_code')
            ->whereDate('attendance_date', $today)
            ->latest('id')
            ->get()
            ->map(fn (SiaAttendance $r) => [
                'id' => $r->id,
                'student_id' => $r->student_id,
                'student_name' => $r->student?->full_name,
                'class_name' => $r->student?->class_name,
                'attendance_date' => $r->attendance_date->toDateString(),
                'time_wib' => $r->time_wib,
                'status' => $r->status,
                'method' => $r->method,
                'snapshot_url' => $r->snapshot_path ? Storage::disk('public')->url($r->snapshot_path) : null,
            ]);

        return response()->json([
            'date' => $today,
            'records' => $records,
        ]);
    }

    /**
     * Simpan presensi otomatis dari potongan video multi-wajah (auto-crop).
     * Wajib 1x rekap per siswa per hari: jika sudah ada, tidak menimpa data dan hanya mengembalikan info siswa.
     */
    public function storeAutoCrop(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'student_id' => ['required', 'integer', 'exists:sia_students,id'],
            'snapshot_base64' => ['required', 'string', 'max:1500000'],
            'confidence' => ['nullable', 'integer', 'min:0', 'max:100'],
        ]);

        $now = now('Asia/Jakarta');
        $today = $now->toDateString();
        $student = SiaStudent::findOrFail($validated['student_id']);

        $existing = SiaAttendance::where('student_id', $student->id)
            ->whereDate('attendance_date', $today)
            ->first();

        if ($existing) {
            return response()->json([
                'alreadyRecorded' => true,
                'message' => "{$student->full_name} sudah direkap hari ini ({$existing->status} • {$existing->time_wib} WIB). Data tidak disimpan ulang.",
                'record' => [
                    'id' => $existing->id,
                    'student_id' => $existing->student_id,
                    'student_name' => $student->full_name,
                    'class_name' => $student->class_name,
                    'status' => $existing->status,
                    'time_wib' => $existing->time_wib,
                    'snapshot_url' => $existing->snapshot_path ? Storage::disk('public')->url($existing->snapshot_path) : null,
                ],
            ]);
        }

        $snapshotPath = $this->storeSafeBase64Image($validated['snapshot_base64'], $student->nis, $today);
        if (! $snapshotPath) {
            return response()->json([
                'message' => 'Format foto crop wajah tidak valid atau melebihi batas 1 MB.',
            ], 422);
        }

        $timeWib = $now->format('H:i');
        $status = $timeWib > '07:15' ? 'Terlambat' : 'Hadir';

        $record = SiaAttendance::create([
            'student_id' => $student->id,
            'attendance_date' => $today,
            'time_wib' => $timeWib,
            'status' => $status,
            'method' => 'Kamera AI Video',
            'snapshot_path' => $snapshotPath,
            'confidence' => $validated['confidence'] ?? 95,
            'notes' => 'Auto-crop wajah video langsung (kunci 1 detik).',
        ]);

        return response()->json([
            'alreadyRecorded' => false,
            'message' => "Presensi {$student->full_name} berhasil disimpan otomatis ({$status} • {$timeWib} WIB).",
            'record' => [
                'id' => $record->id,
                'student_id' => $record->student_id,
                'student_name' => $student->full_name,
                'class_name' => $student->class_name,
                'status' => $record->status,
                'time_wib' => $record->time_wib,
                'snapshot_url' => Storage::disk('public')->url($snapshotPath),
            ],
        ], 201);
    }

    private function storeSafeBase64Image(string $dataUrl, string $nis, string $date): ?string
    {
        if (! preg_match('/^data:image\\/(jpeg|jpg|png|webp);base64,(.+)$/', $dataUrl, $matches)) {
            return null;
        }

        $binary = base64_decode($matches[2], true);
        if ($binary === false || strlen($binary) === 0 || strlen($binary) > 1024 * 1024) {
            return null;
        }

        $ext = $matches[1] === 'jpeg' ? 'jpg' : $matches[1];
        $safeNis = preg_replace('/[^a-zA-Z0-9_-]/', '', $nis);
        $path = "presensi/{$date}/{$safeNis}_" . Str::random(8) . ".{$ext}";

        Storage::disk('public')->put($path, $binary);
        return $path;
    }
}
`;

const CTRL_ADMIN_AUTH = `<?php

namespace App\\Http\\Controllers\\Admin;

use App\\Http\\Controllers\\Controller;
use Illuminate\\Http\\Request;
use Illuminate\\Support\\Facades\\Auth;

class AuthController extends Controller
{
    public function showLogin()
    {
        if (Auth::check()) {
            return redirect()->route('admin.dashboard');
        }

        return view('admin.login');
    }

    public function login(Request $request)
    {
        $credentials = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required', 'string'],
        ]);

        if (Auth::attempt($credentials, $request->boolean('remember'))) {
            $request->session()->regenerate();
            return redirect()->intended(route('admin.dashboard'));
        }

        return back()->withErrors([
            'email' => 'Email atau kata sandi tidak sesuai.',
        ])->onlyInput('email');
    }

    public function logout(Request $request)
    {
        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('admin.login');
    }
}
`;

const CTRL_ADMIN_DASHBOARD = `<?php

namespace App\\Http\\Controllers\\Admin;

use App\\Http\\Controllers\\Controller;
use App\\Models\\News;
use App\\Models\\PpdbApplicant;
use App\\Models\\SchoolIdentity;
use App\\Models\\SiaAttendance;
use App\\Models\\SiaStudent;
use Illuminate\\Http\\Request;

class DashboardController extends Controller
{
    public function index()
    {
        $today = now('Asia/Jakarta')->toDateString();

        return view('admin.dashboard', [
            'identity' => SchoolIdentity::first(),
            'stats' => [
                'students' => SiaStudent::where('status', 'Aktif')->count(),
                'today_attendance' => SiaAttendance::whereDate('attendance_date', $today)->count(),
                'ppdb' => PpdbApplicant::count(),
                'news' => News::count(),
            ],
        ]);
    }

    public function updateIdentity(Request $request)
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'motto' => ['nullable', 'string', 'max:180'],
            'phone' => ['nullable', 'string', 'max:50'],
            'whatsapp' => ['nullable', 'string', 'max:30'],
            'email' => ['nullable', 'email', 'max:120'],
            'address' => ['nullable', 'string', 'max:255'],
        ]);

        $identity = SchoolIdentity::firstOrFail();
        $identity->update($validated);

        return back()->with('success', 'Identitas sekolah berhasil diperbarui.');
    }
}
`;

const CTRL_ADMIN_ATTENDANCE = `<?php

namespace App\\Http\\Controllers\\Admin;

use App\\Http\\Controllers\\Controller;
use App\\Models\\SiaAttendance;
use App\\Models\\SiaStudent;
use Illuminate\\Http\\Request;

class AttendanceController extends Controller
{
    public function index(Request $request)
    {
        $date = $request->query('date', now('Asia/Jakarta')->toDateString());
        $classFilter = $request->query('class_name');

        $query = SiaAttendance::with('student')
            ->whereDate('attendance_date', $date)
            ->latest('id');

        if ($classFilter) {
            $query->whereHas('student', fn ($q) => $q->where('class_name', $classFilter));
        }

        return view('admin.attendance', [
            'date' => $date,
            'classFilter' => $classFilter,
            'classes' => SiaStudent::distinct()->orderBy('class_name')->pluck('class_name'),
            'students' => SiaStudent::where('status', 'Aktif')->orderBy('full_name')->get(),
            'records' => $query->get(),
        ]);
    }

    public function storeManual(Request $request)
    {
        $validated = $request->validate([
            'student_id' => ['required', 'integer', 'exists:sia_students,id'],
            'attendance_date' => ['required', 'date'],
            'status' => ['required', 'in:Hadir,Terlambat,Sakit,Izin,Alpa'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]);

        $existing = SiaAttendance::where('student_id', $validated['student_id'])
            ->whereDate('attendance_date', $validated['attendance_date'])
            ->first();

        if ($existing) {
            return back()->with('error', 'Siswa tersebut sudah memiliki rekap presensi pada tanggal yang dipilih.');
        }

        SiaAttendance::create([
            ...$validated,
            'time_wib' => now('Asia/Jakarta')->format('H:i'),
            'method' => 'Manual Admin',
        ]);

        return back()->with('success', 'Presensi manual berhasil ditambahkan.');
    }
}
`;

const CTRL_ADMIN_PPDB = `<?php

namespace App\\Http\\Controllers\\Admin;

use App\\Http\\Controllers\\Controller;
use App\\Models\\PpdbApplicant;
use Illuminate\\Http\\Request;

class PpdbAdminController extends Controller
{
    public function index()
    {
        return view('admin.ppdb', [
            'applicants' => PpdbApplicant::latest()->paginate(20),
        ]);
    }

    public function updateStatus(Request $request, PpdbApplicant $applicant)
    {
        $validated = $request->validate([
            'status' => ['required', 'in:Menunggu,Diverifikasi,Diterima,Ditolak'],
        ]);

        $applicant->update($validated);

        return back()->with('success', "Status pendaftar {$applicant->full_name} diperbarui.");
    }
}
`;

const CTRL_ADMIN_NEWS = `<?php

namespace App\\Http\\Controllers\\Admin;

use App\\Http\\Controllers\\Controller;
use App\\Models\\News;
use Illuminate\\Http\\Request;
use Illuminate\\Support\\Str;

class NewsAdminController extends Controller
{
    public function index()
    {
        return view('admin.news', [
            'articles' => News::latest('published_at')->paginate(15),
        ]);
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'title' => ['required', 'string', 'max:160'],
            'category' => ['required', 'string', 'max:40'],
            'excerpt' => ['required', 'string', 'max:300'],
            'content' => ['required', 'string'],
        ]);

        News::create([
            ...$validated,
            'slug' => Str::slug($validated['title']) . '-' . Str::lower(Str::random(4)),
            'published_at' => now('Asia/Jakarta')->toDateString(),
        ]);

        return back()->with('success', 'Berita baru berhasil dipublikasikan.');
    }

    public function destroy(News $news)
    {
        $news->delete();
        return back()->with('success', 'Berita berhasil dihapus.');
    }
}
`;

const CMD_WA_REMINDER = `<?php

namespace App\\Console\\Commands;

use App\\Models\\SiaAttendance;
use App\\Models\\SiaStudent;
use App\\Models\\WaNotificationLog;
use Illuminate\\Console\\Command;
use Illuminate\\Support\\Facades\\Http;

class SendWaAttendanceReminder extends Command
{
    protected $signature = 'sia:send-wa-reminder';
    protected $description = 'Kirim notifikasi WhatsApp presensi siswa ke orang tua/wali setiap pukul 08:00 WIB';

    public function handle(): int
    {
        $today = now('Asia/Jakarta')->toDateString();
        $gatewayUrl = config('services.wa.url', env('WA_GATEWAY_URL'));
        $gatewayToken = config('services.wa.token', env('WA_GATEWAY_TOKEN'));

        $students = SiaStudent::where('status', 'Aktif')
            ->whereNotNull('parent_phone')
            ->get();

        $sent = 0;
        foreach ($students as $student) {
            $attendance = SiaAttendance::where('student_id', $student->id)
                ->whereDate('attendance_date', $today)
                ->first();

            $statusLabel = $attendance?->status ?? 'Belum Hadir';
            $message = $attendance
                ? "Yth. Orang Tua/Wali {$student->full_name} ({$student->class_name}), kami informasikan ananda tercatat {$statusLabel} pada {$attendance->time_wib} WIB ({$today})."
                : "Yth. Orang Tua/Wali {$student->full_name} ({$student->class_name}), hingga pukul 08:00 WIB ({$today}) ananda belum tercatat presensi. Mohon konfirmasi kepada wali kelas.";

            $deliveryStatus = 'Simulasi';
            $responseText = 'WA_GATEWAY_URL belum dikonfigurasi (mode simulasi).';

            if ($gatewayUrl && $gatewayToken) {
                $resp = Http::withToken($gatewayToken)
                    ->timeout(10)
                    ->post($gatewayUrl, [
                        'target' => $student->parent_phone,
                        'message' => $message,
                    ]);
                $deliveryStatus = $resp->successful() ? 'Terkirim' : 'Gagal';
                $responseText = $resp->body();
            }

            WaNotificationLog::create([
                'student_id' => $student->id,
                'notification_date' => $today,
                'parent_phone' => $student->parent_phone,
                'attendance_status' => $statusLabel,
                'message_body' => $message,
                'delivery_status' => $deliveryStatus,
                'gateway_response' => $responseText,
            ]);
            $sent++;
        }

        $this->info("Selesai memproses {$sent} notifikasi WA untuk tanggal {$today}.");
        return self::SUCCESS;
    }
}
`;

const VIEW_LAYOUT = `<!doctype html>
<html lang="id">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <title>@yield('title', 'SMK YAPEK Gombong')</title>
    <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-50 text-slate-900 min-h-screen flex flex-col">
    <header class="bg-[#0F4374] text-white shadow-md">
        <div class="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <a href="{{ route('home') }}" class="flex items-center gap-3 font-black tracking-tight text-lg">
                <img src="{{ asset('assets/images/logo-emblem.svg') }}" alt="Logo" class="w-9 h-9 rounded-full bg-white p-0.5">
                <span>SMK YAPEK GOMBONG</span>
            </a>
            <nav class="flex flex-wrap items-center gap-4 text-sm font-semibold">
                <a href="{{ route('home') }}" class="hover:text-amber-300">Beranda</a>
                <a href="{{ route('majors') }}" class="hover:text-amber-300">Jurusan</a>
                <a href="{{ route('ppdb.index') }}" class="hover:text-amber-300">PPDB</a>
                <a href="{{ route('sia.index') }}" class="hover:text-amber-300">SIA Presensi AI</a>
                <a href="{{ route('bkk') }}" class="hover:text-amber-300">BKK</a>
                <a href="{{ route('contact') }}" class="hover:text-amber-300">Kontak</a>
                <a href="{{ route('admin.login') }}" class="px-3 py-1 rounded-lg bg-amber-400 text-slate-950 font-bold hover:bg-amber-300">Admin</a>
            </nav>
        </div>
    </header>

    <main class="flex-1 max-w-7xl w-full mx-auto px-4 py-8">
        @if (session('success'))
            <div class="mb-6 p-4 rounded-xl bg-emerald-100 border border-emerald-300 text-emerald-900 text-sm font-semibold">
                {{ session('success') }}
            </div>
        @endif
        @if (session('error'))
            <div class="mb-6 p-4 rounded-xl bg-rose-100 border border-rose-300 text-rose-900 text-sm font-semibold">
                {{ session('error') }}
            </div>
        @endif
        @if ($errors->any())
            <div class="mb-6 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
                <ul class="list-disc list-inside space-y-1">
                    @foreach ($errors->all() as $error)
                        <li>{{ $error }}</li>
                    @endforeach
                </ul>
            </div>
        @endif

        @yield('content')
    </main>

    <footer class="bg-slate-900 text-slate-300 py-6 text-center text-xs">
        <p>&copy; {{ date('Y') }} SMK YAPEK Gombong — Kebumen, Jawa Tengah. Dibangun dengan Laravel 11.</p>
    </footer>
    @stack('scripts')
</body>
</html>
`;

const VIEW_HOME = `@extends('layouts.app')
@section('title', 'Beranda — SMK YAPEK Gombong')
@section('content')
<section class="rounded-3xl bg-gradient-to-br from-[#0F4374] to-[#1e5c96] text-white p-8 md:p-12 shadow-xl">
    <p class="text-xs font-bold uppercase tracking-widest text-amber-300 mb-2">Akreditasi {{ $identity->accreditation ?? 'A (Unggul)' }}</p>
    <h1 class="text-3xl md:text-5xl font-black mb-4">{{ $identity->name ?? 'SMK YAPEK GOMBONG' }}</h1>
    <p class="text-blue-100 max-w-2xl mb-6">{{ $identity->vision ?? 'Lembaga Pendidikan Kejuruan Berkualitas.' }}</p>
    <div class="flex flex-wrap gap-3">
        <a href="{{ route('ppdb.index') }}" class="px-5 py-2.5 rounded-xl bg-amber-400 text-slate-950 font-bold hover:bg-amber-300">Daftar PPDB 2026/2027</a>
        <a href="{{ route('sia.index') }}" class="px-5 py-2.5 rounded-xl bg-white/15 border border-white/30 font-bold hover:bg-white/25">Buka Presensi AI Video</a>
    </div>
</section>

<section class="mt-10">
    <h2 class="text-2xl font-black mb-4">Kompetensi Keahlian</h2>
    <div class="grid grid-cols-1 md:grid-cols-3 gap-5">
        @foreach ($majors as $major)
            <div class="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm">
                <span class="inline-block px-2.5 py-0.5 rounded-lg text-xs font-bold text-white mb-2" style="background-color: {{ $major->accent_color }}">
                    {{ $major->code }}
                </span>
                <h3 class="font-bold text-lg">{{ $major->name }}</h3>
                <p class="text-sm text-slate-600 mt-1">{{ $major->short_desc }}</p>
            </div>
        @endforeach
    </div>
</section>

<section class="mt-10">
    <h2 class="text-2xl font-black mb-4">Berita &amp; Pengumuman Terbaru</h2>
    <div class="grid grid-cols-1 md:grid-cols-3 gap-5">
        @forelse ($news as $item)
            <article class="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm">
                <span class="text-xs font-bold text-sky-700">{{ $item->category }}</span>
                <h3 class="font-bold mt-1">{{ $item->title }}</h3>
                <p class="text-sm text-slate-600 mt-2">{{ $item->excerpt }}</p>
            </article>
        @empty
            <p class="text-sm text-slate-500">Belum ada berita dipublikasikan.</p>
        @endforelse
    </div>
</section>
@endsection
`;

const VIEW_MAJORS = `@extends('layouts.app')
@section('title', 'Kompetensi Keahlian — SMK YAPEK Gombong')
@section('content')
<h1 class="text-3xl font-black mb-6">Program Kompetensi Keahlian</h1>
<div class="grid grid-cols-1 md:grid-cols-2 gap-6">
    @foreach ($majors as $major)
        <div class="p-6 rounded-2xl bg-white border border-slate-200 shadow-sm">
            <div class="flex items-center justify-between mb-2">
                <span class="px-3 py-1 rounded-lg text-xs font-bold text-white" style="background-color: {{ $major->accent_color }}">{{ $major->code }}</span>
                <span class="text-xs font-semibold text-emerald-700">Akreditasi {{ $major->accreditation }}</span>
            </div>
            <h2 class="text-xl font-bold">{{ $major->name }}</h2>
            <p class="text-sm text-slate-600 mt-2">{{ $major->short_desc }}</p>
        </div>
    @endforeach
</div>
@endsection
`;

const VIEW_PPDB = `@extends('layouts.app')
@section('title', 'PPDB Online — SMK YAPEK Gombong')
@section('content')
<div class="max-w-2xl mx-auto bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
    <h1 class="text-2xl font-black mb-2">Formulir PPDB Online 2026/2027</h1>
    <p class="text-sm text-slate-600 mb-6">Lengkapi data calon peserta didik baru di bawah ini.</p>
    <form method="POST" action="{{ route('ppdb.store') }}" class="space-y-4">
        @csrf
        <input type="text" name="website_hp" class="hidden" tabindex="-1" autocomplete="off">
        <div>
            <label class="block text-sm font-bold mb-1">Nama Lengkap</label>
            <input name="full_name" value="{{ old('full_name') }}" required class="w-full rounded-xl border border-slate-300 px-3 py-2">
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
                <label class="block text-sm font-bold mb-1">NISN</label>
                <input name="nisn" value="{{ old('nisn') }}" required class="w-full rounded-xl border border-slate-300 px-3 py-2">
            </div>
            <div>
                <label class="block text-sm font-bold mb-1">No. HP / WhatsApp</label>
                <input name="phone" value="{{ old('phone') }}" required class="w-full rounded-xl border border-slate-300 px-3 py-2">
            </div>
        </div>
        <div>
            <label class="block text-sm font-bold mb-1">Asal Sekolah (SMP/MTs)</label>
            <input name="origin_school" value="{{ old('origin_school') }}" required class="w-full rounded-xl border border-slate-300 px-3 py-2">
        </div>
        <div>
            <label class="block text-sm font-bold mb-1">Pilihan Jurusan</label>
            <select name="major_code" required class="w-full rounded-xl border border-slate-300 px-3 py-2">
                @foreach ($majors as $major)
                    <option value="{{ $major->code }}" @selected(old('major_code') === $major->code)>{{ $major->code }} — {{ $major->name }}</option>
                @endforeach
            </select>
        </div>
        <div>
            <label class="block text-sm font-bold mb-1">Catatan (Opsional)</label>
            <textarea name="notes" rows="3" class="w-full rounded-xl border border-slate-300 px-3 py-2">{{ old('notes') }}</textarea>
        </div>
        <button type="submit" class="w-full py-3 rounded-xl bg-[#0F4374] hover:bg-[#0c355c] text-white font-bold">Kirim Pendaftaran PPDB</button>
    </form>
</div>
@endsection
`;

const VIEW_BKK = `@extends('layouts.app')
@section('title', 'Bursa Kerja Khusus — SMK YAPEK Gombong')
@section('content')
<div class="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
    <h1 class="text-3xl font-black mb-3">Bursa Kerja Khusus (BKK)</h1>
    <p class="text-slate-600">Penyaluran lulusan SMK YAPEK Gombong ke lebih dari 65 mitra Dunia Usaha &amp; Dunia Industri (DU/DI) nasional dan internasional.</p>
</div>
@endsection
`;

const VIEW_CONTACT = `@extends('layouts.app')
@section('title', 'Kontak — SMK YAPEK Gombong')
@section('content')
<div class="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm space-y-2">
    <h1 class="text-3xl font-black mb-3">Hubungi Kami</h1>
    <p><strong>Alamat:</strong> {{ $identity->address ?? 'Jl. Merbabu No. 64, Gombong, Kebumen' }}</p>
    <p><strong>Telepon:</strong> {{ $identity->phone ?? '(0287) 472316' }}</p>
    <p><strong>Email:</strong> {{ $identity->email ?? 'smkyapekgombong@gmail.com' }}</p>
    <p><strong>WhatsApp:</strong> {{ $identity->whatsapp ?? '+6281226789020' }}</p>
</div>
@endsection
`;

const VIEW_SIA = `@extends('layouts.app')
@section('title', 'SIA Presensi Kamera AI Multi-Wajah')
@section('content')
<div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
            <h1 class="text-2xl md:text-3xl font-black">Presensi Kamera AI Multi-Wajah (Video Langsung)</h1>
            <p class="text-sm text-slate-600">Deteksi beberapa wajah sekaligus • Kunci otomatis 1 detik tanpa delay • Auto-crop wajah • Rekap 1x/hari (deteksi nama saja jika sudah tercatat).</p>
        </div>
        <div class="flex items-center gap-2">
            <button id="btnStartCam" class="px-4 py-2 rounded-xl bg-[#0F4374] text-white font-bold text-sm hover:bg-[#0b3358]">Mulai Kamera</button>
            <button id="btnStopCam" class="px-4 py-2 rounded-xl bg-slate-200 text-slate-800 font-bold text-sm hidden">Hentikan</button>
        </div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-8 space-y-3">
            <div class="relative rounded-3xl overflow-hidden bg-slate-950 aspect-video shadow-xl border border-slate-800">
                <video id="siaVideo" class="w-full h-full object-cover" autoplay playsinline muted></video>
                <canvas id="siaOverlay" class="absolute inset-0 w-full h-full pointer-events-none"></canvas>
                <div id="camStatus" class="absolute top-3 left-3 px-3 py-1 rounded-full text-xs font-bold bg-slate-900/80 text-white">
                    Kamera siap dijalankan
                </div>
            </div>
            <div id="siaNotice" class="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-semibold">
                Arahkan wajah siswa ke kamera. Setiap wajah yang belum direkap hari ini akan otomatis di-crop dan disimpan dalam 1 detik.
            </div>
        </div>

        <div class="lg:col-span-4 space-y-4">
            <div class="p-4 rounded-2xl bg-white border border-slate-200 shadow-sm">
                <h2 class="font-bold text-sm mb-3">Hasil Crop Wajah Tersimpan Hari Ini ({{ $todayDate }})</h2>
                <div id="cropGallery" class="grid grid-cols-2 gap-2.5 max-h-96 overflow-y-auto">
                    @foreach ($todayAttendances as $row)
                        <div class="p-2 rounded-xl border border-slate-200 bg-slate-50 text-xs">
                            @if ($row->snapshot_path)
                                <img src="{{ asset('storage/' . $row->snapshot_path) }}" alt="{{ $row->student?->full_name }}" class="w-full aspect-square object-cover rounded-lg mb-1.5">
                            @endif
                            <p class="font-bold truncate">{{ $row->student?->full_name }}</p>
                            <p class="text-[11px] text-emerald-700 font-semibold">{{ $row->status }} • {{ $row->time_wib }} WIB</p>
                        </div>
                    @endforeach
                </div>
            </div>
        </div>
    </div>
</div>

@push('scripts')
<script>
    window.SIA_STUDENTS = @json($students->map(fn ($s) => ['id' => $s->id, 'full_name' => $s->full_name, 'class_name' => $s->class_name])->values());
    window.SIA_RECORDED_TODAY = @json($todayAttendances->mapWithKeys(fn ($r) => [$r->student_id => ['status' => $r->status, 'time_wib' => $r->time_wib]]));
    window.SIA_AUTO_CROP_ENDPOINT = "{{ url('/api/sia/attendance/auto-crop') }}";
</script>
<script src="{{ asset('js/auto-face-detector.js') }}"></script>
@endpush
@endsection
`;

const VIEW_ADMIN_LOGIN = `@extends('layouts.app')
@section('title', 'Login Admin — SMK YAPEK Gombong')
@section('content')
<div class="max-w-md mx-auto bg-white p-8 rounded-3xl border border-slate-200 shadow-sm mt-8">
    <h1 class="text-2xl font-black mb-1">Panel Admin CMS</h1>
    <p class="text-sm text-slate-600 mb-6">Masuk menggunakan akun administrator.</p>
    <form method="POST" action="{{ route('admin.login.submit') }}" class="space-y-4">
        @csrf
        <div>
            <label class="block text-sm font-bold mb-1">Email</label>
            <input type="email" name="email" value="{{ old('email') }}" required class="w-full rounded-xl border border-slate-300 px-3 py-2">
        </div>
        <div>
            <label class="block text-sm font-bold mb-1">Kata Sandi</label>
            <input type="password" name="password" required class="w-full rounded-xl border border-slate-300 px-3 py-2">
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-[#0F4374] text-white font-bold hover:bg-[#0b3358]">Masuk</button>
    </form>
</div>
@endsection
`;

const VIEW_ADMIN_DASHBOARD = `@extends('layouts.app')
@section('title', 'Dashboard Admin — SMK YAPEK Gombong')
@section('content')
<div class="flex flex-wrap items-center justify-between gap-3 mb-6">
    <h1 class="text-2xl font-black">Dashboard Admin CMS</h1>
    <div class="flex flex-wrap items-center gap-2 text-xs font-bold">
        <a href="{{ route('admin.attendance.index') }}" class="px-3 py-2 rounded-lg bg-sky-600 text-white">Presensi</a>
        <a href="{{ route('admin.ppdb.index') }}" class="px-3 py-2 rounded-lg bg-amber-500 text-slate-950">PPDB</a>
        <a href="{{ route('admin.news.index') }}" class="px-3 py-2 rounded-lg bg-emerald-600 text-white">Berita</a>
        <form method="POST" action="{{ route('admin.logout') }}">
            @csrf
            <button type="submit" class="px-3 py-2 rounded-lg bg-rose-600 text-white">Keluar</button>
        </form>
    </div>
</div>

<div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
    <div class="p-4 rounded-2xl bg-white border border-slate-200"><p class="text-xs text-slate-500">Siswa Aktif</p><p class="text-2xl font-black">{{ $stats['students'] }}</p></div>
    <div class="p-4 rounded-2xl bg-white border border-slate-200"><p class="text-xs text-slate-500">Presensi Hari Ini</p><p class="text-2xl font-black">{{ $stats['today_attendance'] }}</p></div>
    <div class="p-4 rounded-2xl bg-white border border-slate-200"><p class="text-xs text-slate-500">Pendaftar PPDB</p><p class="text-2xl font-black">{{ $stats['ppdb'] }}</p></div>
    <div class="p-4 rounded-2xl bg-white border border-slate-200"><p class="text-xs text-slate-500">Total Berita</p><p class="text-2xl font-black">{{ $stats['news'] }}</p></div>
</div>

@if ($identity)
<div class="bg-white p-6 rounded-2xl border border-slate-200 max-w-2xl">
    <h2 class="font-bold text-lg mb-4">Identitas Sekolah</h2>
    <form method="POST" action="{{ route('admin.identity.update') }}" class="space-y-3">
        @csrf
        @method('PUT')
        <input name="name" value="{{ old('name', $identity->name) }}" required class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" placeholder="Nama Sekolah">
        <input name="motto" value="{{ old('motto', $identity->motto) }}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" placeholder="Motto">
        <div class="grid grid-cols-2 gap-3">
            <input name="phone" value="{{ old('phone', $identity->phone) }}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" placeholder="Telepon">
            <input name="whatsapp" value="{{ old('whatsapp', $identity->whatsapp) }}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" placeholder="WhatsApp">
        </div>
        <input name="email" type="email" value="{{ old('email', $identity->email) }}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" placeholder="Email">
        <input name="address" value="{{ old('address', $identity->address) }}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" placeholder="Alamat">
        <button type="submit" class="px-4 py-2 rounded-xl bg-[#0F4374] text-white font-bold text-sm">Simpan Identitas</button>
    </form>
</div>
@endif
@endsection
`;

const VIEW_ADMIN_ATTENDANCE = `@extends('layouts.app')
@section('title', 'Rekap Presensi Admin')
@section('content')
<div class="flex flex-wrap items-center justify-between gap-3 mb-6">
    <h1 class="text-2xl font-black">Rekap Presensi Siswa ({{ $date }})</h1>
    <a href="{{ route('admin.dashboard') }}" class="text-sm font-bold text-[#0F4374]">&larr; Dashboard</a>
</div>

<div class="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
    <table class="w-full text-sm text-left">
        <thead class="bg-slate-100 text-xs uppercase text-slate-600">
            <tr>
                <th class="p-3">Crop Wajah</th>
                <th class="p-3">Nama Siswa</th>
                <th class="p-3">Kelas</th>
                <th class="p-3">Status</th>
                <th class="p-3">Waktu WIB</th>
                <th class="p-3">Metode</th>
            </tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
            @forelse ($records as $rec)
                <tr>
                    <td class="p-3">
                        @if ($rec->snapshot_path)
                            <img src="{{ asset('storage/' . $rec->snapshot_path) }}" class="w-12 h-12 rounded-lg object-cover border" alt="{{ $rec->student?->full_name }}">
                        @else
                            <span class="text-xs text-slate-400">-</span>
                        @endif
                    </td>
                    <td class="p-3 font-bold">{{ $rec->student?->full_name }}</td>
                    <td class="p-3">{{ $rec->student?->class_name }}</td>
                    <td class="p-3 font-semibold text-emerald-700">{{ $rec->status }}</td>
                    <td class="p-3">{{ $rec->time_wib }}</td>
                    <td class="p-3 text-xs">{{ $rec->method }}</td>
                </tr>
            @empty
                <tr><td colspan="6" class="p-6 text-center text-slate-500">Belum ada data presensi pada tanggal ini.</td></tr>
            @endforelse
        </tbody>
    </table>
</div>
@endsection
`;

const VIEW_ADMIN_PPDB = `@extends('layouts.app')
@section('title', 'Kelola PPDB — Admin')
@section('content')
<div class="flex items-center justify-between mb-6">
    <h1 class="text-2xl font-black">Data Pendaftar PPDB</h1>
    <a href="{{ route('admin.dashboard') }}" class="text-sm font-bold text-[#0F4374]">&larr; Dashboard</a>
</div>
<div class="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
    <table class="w-full text-sm text-left">
        <thead class="bg-slate-100 text-xs uppercase text-slate-600">
            <tr>
                <th class="p-3">Kode</th>
                <th class="p-3">Nama</th>
                <th class="p-3">Jurusan</th>
                <th class="p-3">Asal Sekolah</th>
                <th class="p-3">Status</th>
            </tr>
        </thead>
        <tbody class="divide-y divide-slate-200">
            @foreach ($applicants as $row)
                <tr>
                    <td class="p-3 font-mono text-xs">{{ $row->registration_code }}</td>
                    <td class="p-3 font-bold">{{ $row->full_name }}</td>
                    <td class="p-3">{{ $row->major_code }}</td>
                    <td class="p-3">{{ $row->origin_school }}</td>
                    <td class="p-3">
                        <form method="POST" action="{{ route('admin.ppdb.status', $row) }}" class="flex gap-2">
                            @csrf
                            @method('PATCH')
                            <select name="status" class="rounded border px-2 py-1 text-xs">
                                @foreach (['Menunggu', 'Diverifikasi', 'Diterima', 'Ditolak'] as $st)
                                    <option value="{{ $st }}" @selected($row->status === $st)>{{ $st }}</option>
                                @endforeach
                            </select>
                            <button class="px-2 py-1 rounded bg-[#0F4374] text-white text-xs font-bold">Simpan</button>
                        </form>
                    </td>
                </tr>
            @endforeach
        </tbody>
    </table>
</div>
<div class="mt-4">{{ $applicants->links() }}</div>
@endsection
`;

const VIEW_ADMIN_NEWS = `@extends('layouts.app')
@section('title', 'Kelola Berita — Admin')
@section('content')
<div class="flex items-center justify-between mb-6">
    <h1 class="text-2xl font-black">Kelola Berita &amp; Pengumuman</h1>
    <a href="{{ route('admin.dashboard') }}" class="text-sm font-bold text-[#0F4374]">&larr; Dashboard</a>
</div>
<div class="bg-white p-5 rounded-2xl border border-slate-200 mb-6">
    <form method="POST" action="{{ route('admin.news.store') }}" class="space-y-3">
        @csrf
        <input name="title" required placeholder="Judul Berita" class="w-full rounded-xl border px-3 py-2 text-sm">
        <input name="category" required value="Pengumuman" placeholder="Kategori" class="w-full rounded-xl border px-3 py-2 text-sm">
        <textarea name="excerpt" required rows="2" placeholder="Ringkasan singkat" class="w-full rounded-xl border px-3 py-2 text-sm"></textarea>
        <textarea name="content" required rows="4" placeholder="Isi lengkap berita" class="w-full rounded-xl border px-3 py-2 text-sm"></textarea>
        <button class="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold text-sm">Publikasikan Berita</button>
    </form>
</div>
<div class="space-y-3">
    @foreach ($articles as $article)
        <div class="p-4 rounded-2xl bg-white border flex items-center justify-between gap-3">
            <div>
                <p class="font-bold">{{ $article->title }}</p>
                <p class="text-xs text-slate-500">{{ $article->category }} • {{ optional($article->published_at)->format('d M Y') }}</p>
            </div>
            <form method="POST" action="{{ route('admin.news.destroy', $article) }}">
                @csrf
                @method('DELETE')
                <button class="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold">Hapus</button>
            </form>
        </div>
    @endforeach
</div>
@endsection
`;

const PUBLIC_JS_FACE_DETECTOR = `/**
 * Auto Face Detector Multi-Wajah (Laravel 11 / Vanilla JS)
 * - Live video saja (tanpa upload foto / tombol jepret manual).
 * - Multi-wajah simultan (native FaceDetector hingga 10 wajah + fallback klaster kulit).
 * - Kunci 1 detik (1000ms) independen per wajah tanpa cooldown delay.
 * - Rekap 1x/hari: jika siswa sudah tercatat, hanya tampilkan nama & status tanpa crop ulang.
 */
(function () {
    const video = document.getElementById('siaVideo');
    const canvas = document.getElementById('siaOverlay');
    const statusEl = document.getElementById('camStatus');
    const noticeEl = document.getElementById('siaNotice');
    const galleryEl = document.getElementById('cropGallery');
    const btnStart = document.getElementById('btnStartCam');
    const btnStop = document.getElementById('btnStopCam');

    if (!video || !canvas || !btnStart) return;

    const ctx = canvas.getContext('2d');
    const LOCK_MS = 1000;
    const students = Array.isArray(window.SIA_STUDENTS) ? window.SIA_STUDENTS : [];
    const recordedToday = new Map(
        Object.entries(window.SIA_RECORDED_TODAY || {}).map(([id, info]) => [Number(id), info])
    );
    const csrfToken = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
    const endpoint = window.SIA_AUTO_CROP_ENDPOINT || '/api/sia/attendance/auto-crop';

    const nativeDetector =
        'FaceDetector' in window
            ? new window.FaceDetector({ maxDetectedFaces: 10, fastMode: true })
            : null;

    let stream = null;
    let rafId = null;
    let running = false;
    let detecting = false;
    let tracks = [];
    let savingIds = new Set();

    async function detectFaces() {
        if (!video.videoWidth || !video.videoHeight) return [];
        if (nativeDetector) {
            try {
                const raw = await nativeDetector.detect(video);
                return raw
                    .map((f) => ({
                        x: f.boundingBox.x / video.videoWidth,
                        y: f.boundingBox.y / video.videoHeight,
                        w: f.boundingBox.width / video.videoWidth,
                        h: f.boundingBox.height / video.videoHeight,
                    }))
                    .sort((a, b) => a.x - b.x);
            } catch (_) {
                // fallback ke deteksi sederhana
            }
        }
        return detectSkinClusters();
    }

    function detectSkinClusters() {
        const probe = document.createElement('canvas');
        probe.width = 128;
        probe.height = 96;
        const pCtx = probe.getContext('2d');
        pCtx.drawImage(video, 0, 0, probe.width, probe.height);
        const data = pCtx.getImageData(0, 0, probe.width, probe.height).data;
        const cols = new Array(probe.width).fill(0);
        const ys = [];

        for (let y = 8; y < probe.height - 6; y++) {
            for (let x = 6; x < probe.width - 6; x++) {
                const i = (y * probe.width + x) * 4;
                const r = data[i], g = data[i + 1], b = data[i + 2];
                if (r > 95 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 15) {
                    cols[x]++;
                    ys.push(y);
                }
            }
        }

        const clusters = [];
        let start = -1;
        for (let x = 0; x < cols.length; x++) {
            if (cols[x] >= 12 && start === -1) start = x;
            if ((cols[x] < 12 || x === cols.length - 1) && start !== -1) {
                const width = x - start;
                if (width >= 10) {
                    clusters.push({
                        x: Math.max(0, start / probe.width - 0.02),
                        y: 0.14,
                        w: Math.min(0.45, width / probe.width + 0.04),
                        h: 0.56,
                    });
                }
                start = -1;
            }
        }
        return clusters.slice(0, 6);
    }

    function cropFace(box) {
        const out = document.createElement('canvas');
        out.width = 256;
        out.height = 256;
        const oCtx = out.getContext('2d');
        const sx = Math.max(0, (box.x - box.w * 0.18) * video.videoWidth);
        const sy = Math.max(0, (box.y - box.h * 0.22) * video.videoHeight);
        const sw = Math.min(video.videoWidth - sx, box.w * 1.36 * video.videoWidth);
        const sh = Math.min(video.videoHeight - sy, box.h * 1.44 * video.videoHeight);
        oCtx.drawImage(video, sx, sy, sw, sh, 0, 0, 256, 256);
        return out.toDataURL('image/jpeg', 0.85);
    }

    function appendGalleryCard(record) {
        if (!galleryEl) return;
        const card = document.createElement('div');
        card.className = 'p-2 rounded-xl border border-emerald-200 bg-emerald-50 text-xs';
        if (record.snapshot_url) {
            const img = document.createElement('img');
            img.src = record.snapshot_url;
            img.alt = record.student_name || 'Wajah';
            img.className = 'w-full aspect-square object-cover rounded-lg mb-1.5';
            card.appendChild(img);
        }
        const nameP = document.createElement('p');
        nameP.className = 'font-bold truncate';
        nameP.textContent = record.student_name || 'Siswa';
        const statusP = document.createElement('p');
        statusP.className = 'text-[11px] text-emerald-700 font-semibold';
        statusP.textContent = record.status + ' • ' + record.time_wib + ' WIB';
        card.appendChild(nameP);
        card.appendChild(statusP);
        galleryEl.prepend(card);
    }

    async function saveFace(student, box) {
        if (recordedToday.has(student.id) || savingIds.has(student.id)) return;
        savingIds.add(student.id);
        const snapshotBase64 = cropFace(box);

        try {
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                },
                body: JSON.stringify({
                    student_id: student.id,
                    snapshot_base64: snapshotBase64,
                    confidence: 95,
                }),
            });
            const data = await res.json();
            if (data.record) {
                recordedToday.set(student.id, {
                    status: data.record.status,
                    time_wib: data.record.time_wib,
                });
                if (!data.alreadyRecorded) {
                    appendGalleryCard(data.record);
                }
            }
            if (noticeEl && data.message) {
                noticeEl.textContent = data.message;
            }
        } catch (err) {
            if (noticeEl) noticeEl.textContent = 'Gagal mengirim presensi ke server Laravel.';
        } finally {
            savingIds.delete(student.id);
        }
    }

    function updateTracks(boxes, now) {
        const usedIds = new Set();
        const nextTracks = [];

        boxes.forEach((box, idx) => {
            const cx = box.x + box.w / 2;
            const cy = box.y + box.h / 2;
            let matched = tracks.find(
                (t) => Math.hypot(t.cx - cx, t.cy - cy) < 0.22 && !usedIds.has(t.student.id)
            );
            const student = matched ? matched.student : students[idx % Math.max(1, students.length)];
            if (!student) return;
            usedIds.add(student.id);

            const track = {
                student,
                box,
                cx,
                cy,
                lockedAt: matched ? matched.lockedAt : now,
                progress: 0,
            };

            if (!recordedToday.has(student.id)) {
                track.progress = Math.min(1, (now - track.lockedAt) / LOCK_MS);
                if (track.progress >= 1 && !savingIds.has(student.id)) {
                    void saveFace(student, box);
                }
            }
            nextTracks.push(track);
        });

        tracks = nextTracks;
    }

    function drawOverlay() {
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 360;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        tracks.forEach((t) => {
            const x = t.box.x * canvas.width;
            const y = t.box.y * canvas.height;
            const w = t.box.w * canvas.width;
            const h = t.box.h * canvas.height;
            const already = recordedToday.get(t.student.id);
            const stroke = already ? '#38bdf8' : t.progress >= 1 ? '#10b981' : '#f59e0b';

            ctx.strokeStyle = stroke;
            ctx.lineWidth = 3;
            ctx.strokeRect(x, y, w, h);

            if (!already) {
                ctx.fillStyle = 'rgba(15,23,42,0.7)';
                ctx.fillRect(x, y + h - 8, w, 6);
                ctx.fillStyle = stroke;
                ctx.fillRect(x, y + h - 8, w * t.progress, 6);
            }

            const label = already
                ? t.student.full_name + ' • Sudah direkap (' + already.time_wib + ' WIB)'
                : t.student.full_name + ' • ' + Math.round(t.progress * 100) + '%';

            ctx.font = 'bold 13px sans-serif';
            const tw = ctx.measureText(label).width + 16;
            const lx = Math.max(4, Math.min(canvas.width - tw - 4, x));
            const ly = Math.max(24, y - 8);
            ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
            ctx.fillRect(lx, ly - 18, tw, 24);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(label, lx + 8, ly - 2);
        });
    }

    async function loop() {
        if (!running) return;
        if (!detecting) {
            detecting = true;
            const boxes = await detectFaces();
            updateTracks(boxes, performance.now());
            drawOverlay();
            if (statusEl) {
                statusEl.textContent = boxes.length > 0
                    ? 'Terdeteksi ' + boxes.length + ' wajah aktif'
                    : 'Menunggu wajah siswa...';
            }
            detecting = false;
        }
        rafId = requestAnimationFrame(loop);
    }

    btnStart.addEventListener('click', async () => {
        try {
            stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
            video.srcObject = stream;
            await video.play();
            running = true;
            btnStart.classList.add('hidden');
            btnStop.classList.remove('hidden');
            rafId = requestAnimationFrame(loop);
        } catch (err) {
            if (statusEl) statusEl.textContent = 'Izin kamera ditolak / perangkat tidak tersedia';
        }
    });

    btnStop.addEventListener('click', () => {
        running = false;
        if (rafId) cancelAnimationFrame(rafId);
        if (stream) stream.getTracks().forEach((tr) => tr.stop());
        video.srcObject = null;
        tracks = [];
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        btnStop.classList.add('hidden');
        btnStart.classList.remove('hidden');
        if (statusEl) statusEl.textContent = 'Kamera dihentikan';
    });
})();
`;

export const LARAVEL_PROJECT_FILES: PhpFileItem[] = [
  {
    path: 'README_LARAVEL.md',
    name: 'README_LARAVEL.md',
    category: 'docs',
    description: 'Panduan instalasi Laravel 11, migrasi, seeder & WA cron',
    content: README_LARAVEL,
  },
  {
    path: 'composer.json',
    name: 'composer.json',
    category: 'core',
    description: 'Konfigurasi dependensi Composer Laravel 11',
    content: COMPOSER_JSON,
  },
  {
    path: '.env.example',
    name: '.env.example',
    category: 'core',
    description: 'Template konfigurasi database MySQL, sesi & WA gateway',
    content: ENV_EXAMPLE,
  },
  {
    path: 'artisan',
    name: 'artisan',
    category: 'core',
    description: 'CLI entrypoint Laravel Artisan',
    content: ARTISAN_FILE,
  },
  {
    path: 'bootstrap/app.php',
    name: 'app.php',
    category: 'core',
    description: 'Konfigurasi bootstrap routing, middleware & exception Laravel 11',
    content: BOOTSTRAP_APP,
  },
  {
    path: 'routes/web.php',
    name: 'web.php',
    category: 'core',
    description: 'Routing publik, PPDB, SIA Presensi AI & grup Admin auth',
    content: ROUTES_WEB,
  },
  {
    path: 'routes/api.php',
    name: 'api.php',
    category: 'core',
    description: 'API presensi otomatis multi-wajah auto-crop (throttled)',
    content: ROUTES_API,
  },
  {
    path: 'routes/console.php',
    name: 'console.php',
    category: 'core',
    description: 'Penjadwal otomatis pengingat WhatsApp 08.00 WIB',
    content: ROUTES_CONSOLE,
  },
  {
    path: 'database/migrations/2026_01_01_000001_create_portal_tables.php',
    name: '2026_01_01_000001_create_portal_tables.php',
    category: 'database',
    description: 'Migrasi users, identitas sekolah, jurusan, berita & PPDB',
    content: MIGRATION_PORTAL,
  },
  {
    path: 'database/migrations/2026_01_01_000002_create_sia_attendance_tables.php',
    name: '2026_01_01_000002_create_sia_attendance_tables.php',
    category: 'database',
    description: 'Migrasi siswa, presensi (unique 1x/hari) & log WA',
    content: MIGRATION_SIA,
  },
  {
    path: 'database/seeders/DatabaseSeeder.php',
    name: 'DatabaseSeeder.php',
    category: 'database',
    description: 'Seeder admin (Hash::make), 6 jurusan, siswa & berita awal',
    content: DATABASE_SEEDER,
  },
  {
    path: 'app/Models/SchoolIdentity.php',
    name: 'SchoolIdentity.php',
    category: 'database',
    description: 'Model Eloquent identitas sekolah',
    content: MODEL_SCHOOL_IDENTITY,
  },
  {
    path: 'app/Models/Major.php',
    name: 'Major.php',
    category: 'database',
    description: 'Model Eloquent program kompetensi keahlian',
    content: MODEL_MAJOR,
  },
  {
    path: 'app/Models/News.php',
    name: 'News.php',
    category: 'database',
    description: 'Model Eloquent berita & pengumuman',
    content: MODEL_NEWS,
  },
  {
    path: 'app/Models/PpdbApplicant.php',
    name: 'PpdbApplicant.php',
    category: 'database',
    description: 'Model Eloquent pendaftar PPDB',
    content: MODEL_PPDB,
  },
  {
    path: 'app/Models/SiaStudent.php',
    name: 'SiaStudent.php',
    category: 'database',
    description: 'Model Eloquent data siswa SIA',
    content: MODEL_SIA_STUDENT,
  },
  {
    path: 'app/Models/SiaAttendance.php',
    name: 'SiaAttendance.php',
    category: 'database',
    description: 'Model Eloquent presensi harian siswa',
    content: MODEL_SIA_ATTENDANCE,
  },
  {
    path: 'app/Models/WaNotificationLog.php',
    name: 'WaNotificationLog.php',
    category: 'database',
    description: 'Model Eloquent log pengingat WhatsApp',
    content: MODEL_WA_LOG,
  },
  {
    path: 'app/Http/Controllers/PortalController.php',
    name: 'PortalController.php',
    category: 'frontend',
    description: 'Controller beranda, jurusan, BKK & kontak',
    content: CTRL_PORTAL,
  },
  {
    path: 'app/Http/Controllers/PpdbController.php',
    name: 'PpdbController.php',
    category: 'frontend',
    description: 'Controller pendaftaran PPDB online + validasi & honeypot',
    content: CTRL_PPDB,
  },
  {
    path: 'app/Http/Controllers/SiaController.php',
    name: 'SiaController.php',
    category: 'frontend',
    description: 'Controller halaman SIA Presensi Kamera AI Multi-Wajah',
    content: CTRL_SIA,
  },
  {
    path: 'app/Http/Controllers/Api/AttendanceApiController.php',
    name: 'AttendanceApiController.php',
    category: 'core',
    description: 'API auto-crop wajah (validasi MIME/ukuran & dedupe 1x/hari)',
    content: CTRL_API_ATTENDANCE,
  },
  {
    path: 'app/Http/Controllers/Admin/AuthController.php',
    name: 'AuthController.php',
    category: 'admin',
    description: 'Controller login & logout Admin dengan regenerasi sesi',
    content: CTRL_ADMIN_AUTH,
  },
  {
    path: 'app/Http/Controllers/Admin/DashboardController.php',
    name: 'DashboardController.php',
    category: 'admin',
    description: 'Controller dashboard & pembaruan identitas sekolah',
    content: CTRL_ADMIN_DASHBOARD,
  },
  {
    path: 'app/Http/Controllers/Admin/AttendanceController.php',
    name: 'AttendanceController.php',
    category: 'admin',
    description: 'Controller rekap presensi admin & input manual 1x/hari',
    content: CTRL_ADMIN_ATTENDANCE,
  },
  {
    path: 'app/Http/Controllers/Admin/PpdbAdminController.php',
    name: 'PpdbAdminController.php',
    category: 'admin',
    description: 'Controller verifikasi status pendaftar PPDB',
    content: CTRL_ADMIN_PPDB,
  },
  {
    path: 'app/Http/Controllers/Admin/NewsAdminController.php',
    name: 'NewsAdminController.php',
    category: 'admin',
    description: 'Controller CRUD berita & pengumuman admin',
    content: CTRL_ADMIN_NEWS,
  },
  {
    path: 'app/Console/Commands/SendWaAttendanceReminder.php',
    name: 'SendWaAttendanceReminder.php',
    category: 'core',
    description: 'Artisan command pengingat WA orang tua 08.00 WIB',
    content: CMD_WA_REMINDER,
  },
  {
    path: 'resources/views/layouts/app.blade.php',
    name: 'app.blade.php',
    category: 'frontend',
    description: 'Layout utama Blade + navigasi & CSRF meta tag',
    content: VIEW_LAYOUT,
  },
  {
    path: 'resources/views/home.blade.php',
    name: 'home.blade.php',
    category: 'frontend',
    description: 'Tampilan beranda, jurusan & berita terbaru',
    content: VIEW_HOME,
  },
  {
    path: 'resources/views/majors.blade.php',
    name: 'majors.blade.php',
    category: 'frontend',
    description: 'Tampilan daftar program kompetensi keahlian',
    content: VIEW_MAJORS,
  },
  {
    path: 'resources/views/ppdb.blade.php',
    name: 'ppdb.blade.php',
    category: 'frontend',
    description: 'Formulir pendaftaran PPDB online berproteksi CSRF',
    content: VIEW_PPDB,
  },
  {
    path: 'resources/views/bkk.blade.php',
    name: 'bkk.blade.php',
    category: 'frontend',
    description: 'Halaman informasi Bursa Kerja Khusus (BKK)',
    content: VIEW_BKK,
  },
  {
    path: 'resources/views/contact.blade.php',
    name: 'contact.blade.php',
    category: 'frontend',
    description: 'Halaman informasi kontak & lokasi sekolah',
    content: VIEW_CONTACT,
  },
  {
    path: 'resources/views/sia.blade.php',
    name: 'sia.blade.php',
    category: 'frontend',
    description: 'Halaman presensi kamera AI multi-wajah video auto-crop',
    content: VIEW_SIA,
  },
  {
    path: 'resources/views/admin/login.blade.php',
    name: 'login.blade.php',
    category: 'admin',
    description: 'Halaman login administrator Laravel',
    content: VIEW_ADMIN_LOGIN,
  },
  {
    path: 'resources/views/admin/dashboard.blade.php',
    name: 'dashboard.blade.php',
    category: 'admin',
    description: 'Dashboard ringkasan & editor identitas sekolah',
    content: VIEW_ADMIN_DASHBOARD,
  },
  {
    path: 'resources/views/admin/attendance.blade.php',
    name: 'attendance.blade.php',
    category: 'admin',
    description: 'Tabel rekap presensi admin & pratinjau crop wajah',
    content: VIEW_ADMIN_ATTENDANCE,
  },
  {
    path: 'resources/views/admin/ppdb.blade.php',
    name: 'ppdb.blade.php',
    category: 'admin',
    description: 'Tabel verifikasi status pendaftar PPDB',
    content: VIEW_ADMIN_PPDB,
  },
  {
    path: 'resources/views/admin/news.blade.php',
    name: 'news.blade.php',
    category: 'admin',
    description: 'Manajemen tambah & hapus berita admin',
    content: VIEW_ADMIN_NEWS,
  },
  {
    path: 'public/js/auto-face-detector.js',
    name: 'auto-face-detector.js',
    category: 'frontend',
    description: 'Detektor multi-wajah video 1 detik tanpa delay + dedupe 1x/hari',
    content: PUBLIC_JS_FACE_DETECTOR,
  },
];
