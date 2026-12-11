<?php

namespace App\Services;

use RuntimeException;

class SqlServerService
{
    public function query(string $sql): array
    {
        $batch = "SET NOCOUNT ON;\n" . $sql . "\nGO\n";
        $tmpFile = tempnam(sys_get_temp_dir(), 'erp_sql_');
        file_put_contents($tmpFile, $batch);

        $cmd = sprintf(
            'sqlcmd -C -S %s,%s -U %s -P %s -d %s -W -h -1 -s "|" -i %s 2>&1',
            escapeshellarg(env('DB_HOST', '127.0.0.1')),
            escapeshellarg(env('DB_PORT', '1433')),
            escapeshellarg(env('DB_USERNAME', 'sa')),
            escapeshellarg(env('DB_PASSWORD', 'ErpPassword123!')),
            escapeshellarg(env('DB_DATABASE', 'erp_system')),
            escapeshellarg($tmpFile)
        );

        exec($cmd, $output, $exitCode);
        @unlink($tmpFile);

        if ($exitCode !== 0) {
            throw new RuntimeException("SQL Server hatası:\n" . implode("\n", $output));
        }

        $rows = [];
        foreach ($output as $line) {
            $trimmed = trim($line);
            if ($trimmed === '' || str_starts_with($trimmed, '---') || str_contains($trimmed, 'rows affected)')) {
                continue;
            }
            $parts = array_map('trim', explode('|', $trimmed));
            $rows[] = $parts;
        }

        return $rows;
    }

    public function queryAssoc(string $selectSql): array
    {
        $batch = "SET NOCOUNT ON;\n" . trim($selectSql) . "\nGO\n";
        $tmpFile = tempnam(sys_get_temp_dir(), 'erp_sql_');
        file_put_contents($tmpFile, $batch);

        $cmd = sprintf(
            'sqlcmd -C -S %s,%s -U %s -P %s -d %s -W -s "|" -i %s 2>&1',
            escapeshellarg(env('DB_HOST', '127.0.0.1')),
            escapeshellarg(env('DB_PORT', '1433')),
            escapeshellarg(env('DB_USERNAME', 'sa')),
            escapeshellarg(env('DB_PASSWORD', 'ErpPassword123!')),
            escapeshellarg(env('DB_DATABASE', 'erp_system')),
            escapeshellarg($tmpFile)
        );

        exec($cmd, $output, $exitCode);
        @unlink($tmpFile);

        if ($exitCode !== 0) {
            throw new RuntimeException("SQL Server hatası:\n" . implode("\n", $output));
        }

        $columns = [];
        $rows = [];
        $foundHeader = false;

        foreach ($output as $line) {
            $trimmed = trim($line);
            if ($trimmed === '' || str_contains($trimmed, 'rows affected)')) {
                continue;
            }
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