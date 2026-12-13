<?php

namespace App\Services;

use Illuminate\Support\Facades\Process;
use RuntimeException;

class SqlServerService
{
    public function query(string $sql, bool $includeHeaders = false): string
    {
        $host = env('DB_HOST', '127.0.0.1');
        $port = env('DB_PORT', '1433');
        $database = env('DB_DATABASE', 'erp_system');
        $username = env('DB_USERNAME', 'sa');
        $password = env('DB_PASSWORD', '');

        $cmd = [
            'sqlcmd',
            '-S', "{$host},{$port}",
            '-U', $username,
            '-P', $password,
            '-d', $database,
            '-C',
            '-N', 'disable',
            '-W',
            '-y', '0',
            '-s', "\t",
            '-Q', $sql,
        ];

        if (! $includeHeaders) {
            $cmd[] = '-h';
            $cmd[] = '-1';
        }

        $result = Process::env([
            'HOME' => '/tmp',
            'PATH' => getenv('PATH') ?: '/usr/local/bin:/usr/bin:/bin',
        ])->run($cmd);

        if ($result->failed()) {
            throw new RuntimeException('SQL Server query failed: ' . trim($result->errorOutput() ?: $result->output()));
        }

        return $result->output();
    }

    public function queryAssoc(string $sql): array
    {
        $cleanSql = trim(preg_replace('/\s+ORDER\s+BY\s+.+$/is', '', $sql) ?? $sql);
        $wrappedSql = "SET NOCOUNT ON; SELECT * FROM ({$cleanSql}) AS _q FOR JSON PATH, INCLUDE_NULL_VALUES;";
        
        try {
            $raw = $this->query($wrappedSql, includeHeaders: false);
            $this->assertNoSqlError($raw);

            $lines = preg_split('/\R/', trim($raw));
            $jsonBuffer = '';

            foreach ($lines as $line) {
                $trimmed = trim($line);
                if ($trimmed === '' || preg_match('/^\(\d+ rows affected\)$/', $trimmed)) {
                    continue;
                }
                $jsonBuffer .= $trimmed;
            }

            if ($jsonBuffer !== '') {
                $decoded = json_decode($jsonBuffer, true);
                if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
                    return array_map(fn (array $row): array => $this->normalizeRow($row), $decoded);
                }
            }
        } catch (RuntimeException $e) {
            throw $e;
        } catch (\Throwable) {
            // JSON parse başarısız olursa sütun başlıklı fallback'e düş
        }

        return $this->parseDelimitedWithHeaders($this->query("SET NOCOUNT ON; {$sql};", includeHeaders: true));
    }

    private function assertNoSqlError(string $output): void
    {
        if (preg_match('/^Msg \d+, Level \d+, State \d+/m', $output)) {
            throw new RuntimeException('SQL Server error: ' . trim($output));
        }
    }

    private function normalizeRow(array $row): array
    {
        $normalized = [];
        foreach ($row as $key => $value) {
            $normalized[(string) $key] = $this->normalizeValue((string) $key, $value);
        }

        return $normalized;
    }

    private function normalizeValue(string $column, mixed $value): mixed
    {
        if ($value === null) {
            return null;
        }

        if (is_int($value) || is_float($value) || is_bool($value)) {
            return $value;
        }

        if (! is_string($value)) {
            return $value;
        }

        $trimmed = trim($value);

        if ($trimmed === '' || strtoupper($trimmed) === 'NULL') {
            return null;
        }

        $protectedColumns = [
            'item_code',
            'order_no',
            'machine_code',
            'status_code',
            'load_flag',
            'week_label',
            'due_date',
            'delivered_date',
            'created_at',
            'updated_at',
        ];

        if (in_array(strtolower($column), $protectedColumns, true)) {
            return $trimmed;
        }

        if (preg_match('/^-?0\d+$/', $trimmed)) {
            return $trimmed;
        }

        if (preg_match('/^-?\d+$/', $trimmed)) {
            $intVal = filter_var($trimmed, FILTER_VALIDATE_INT);

            return $intVal !== false ? $intVal : $trimmed;
        }

        if (preg_match('/^-?\d+\.\d+$/', $trimmed)) {
            return (float) $trimmed;
        }

        return $trimmed;
    }

    private function parseDelimitedWithHeaders(string $raw): array
    {
        $this->assertNoSqlError($raw);

        $lines = preg_split('/\R/', trim($raw));
        $headers = null;
        $rows = [];

        foreach ($lines as $line) {
            $trimmed = trim($line);
            if ($trimmed === '' || preg_match('/^\(\d+ rows affected\)$/', $trimmed)) {
                continue;
            }

            // sqlcmd başlık altındaki "---" satırını atla
            if (preg_match('/^[\-\s\t]+$/', $trimmed)) {
                continue;
            }

            $cols = array_map('trim', explode("\t", $line));

            if ($headers === null) {
                $headers = $cols;
                continue;
            }

            $assoc = [];
            foreach ($headers as $idx => $colName) {
                $key = $colName !== '' ? $colName : "col_{$idx}";
                $assoc[$key] = $this->normalizeValue($key, $cols[$idx] ?? null);
            }
            $rows[] = $assoc;
        }

        return $rows;
    }
}