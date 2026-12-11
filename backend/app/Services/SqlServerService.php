<?php

namespace App\Services;

use RuntimeException;

class SqlServerService
{
    private function runSqlcmd(string $sql, bool $includeHeader): array
    {
        $batch = "SET NOCOUNT ON;\n" . trim($sql) . "\nGO\n";
        $tmpFile = tempnam(sys_get_temp_dir(), 'erp_sql_');
        file_put_contents($tmpFile, $batch);

        $home = getenv('HOME') ?: ('/Users/' . get_current_user());
        putenv("HOME={$home}");

        $headerFlag = $includeHeader ? '' : '-h -1 ';
        $cmd = sprintf(
            'HOME=%s sqlcmd -C -S %s,%s -U %s -P %s -d %s -W %s-s "|" -i %s 2>&1',
            escapeshellarg($home),
            escapeshellarg(env('DB_HOST', '127.0.0.1')),
            escapeshellarg(env('DB_PORT', '1433')),
            escapeshellarg(env('DB_USERNAME', 'sa')),
            escapeshellarg(env('DB_PASSWORD', 'ErpPassword123!')),
            escapeshellarg(env('DB_DATABASE', 'erp_system')),
            $headerFlag,
            escapeshellarg($tmpFile)
        );

        exec($cmd, $output, $exitCode);
        @unlink($tmpFile);

        if ($exitCode !== 0) {
            throw new RuntimeException("SQL Server hatası:\n" . implode("\n", $output));
        }

        $cleanLines = [];
        foreach ($output as $line) {
            $trimmed = trim($line);
            if (
                $trimmed === '' ||
                str_contains($trimmed, 'rows affected)') ||
                str_starts_with($trimmed, "Error getting user's home directory:")
            ) {
                continue;
            }
            $cleanLines[] = $trimmed;
        }

        return $cleanLines;
    }

    public function query(string $sql): array
    {
        $lines = $this->runSqlcmd($sql, false);
        $rows = [];

        foreach ($lines as $trimmed) {
            if (str_starts_with($trimmed, '---')) {
                continue;
            }
            $rows[] = array_map('trim', explode('|', $trimmed));
        }

        return $rows;
    }

    public function queryAssoc(string $selectSql): array
    {
        $lines = $this->runSqlcmd($selectSql, true);
        $columns = [];
        $rows = [];
        $foundHeader = false;

        foreach ($lines as $trimmed) {
            if (preg_match('/^[-|\s]+$/', $trimmed) && str_contains($trimmed, '---')) {
                $foundHeader = true;
                continue;
            }
            if (!$foundHeader) {
                $columns = array_map('trim', explode('|', $trimmed));
            } else {
                $rows[] = array_map('trim', explode('|', $trimmed));
            }
        }

        $assoc = [];
        foreach ($rows as $row) {
            $item = [];
            foreach ($columns as $idx => $col) {
                $item[$col] = $row[$idx] ?? null;
            }
            $assoc[] = $item;
        }

        return $assoc;
    }

    public function execProcedure(string $sql): void
    {
        $this->query($sql);
    }
}