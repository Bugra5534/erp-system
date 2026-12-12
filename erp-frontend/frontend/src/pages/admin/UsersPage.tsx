import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FilterX, KeyRound, Pencil, Search, UserPlus, Users } from 'lucide-react'
import { useCurrentUser } from '../../context/auth-context'
import { useErpData } from '../../context/erp-data-context'
import { useAsyncData } from '../../hooks/useAsyncData'
import { usePageTitle } from '../../hooks/usePageTitle'
import type { AppRoute } from '../../navigation/routes'
import { listUsers } from '../../services/adminService'
import { ROLES, ROLE_LABELS, USER_STATUS_LABELS, type ManagedUser, type Role, type UserStatus } from '../../types/erp'
import type { CsvColumn } from '../../utils/csv'
import { formatDateTime } from '../../utils/format'
import { PageHeader } from '../../components/layout/PageHeader'
import { CsvExportButton } from '../../components/data/CsvExportButton'
import { QueryError, StaleDataWarning } from '../../components/data/QueryState'
import { SearchField } from '../../components/data/SearchField'
import { PasswordResetModal, UserFormModal } from '../../components/admin/UserModals'
import { ActiveBadge, RoleBadge } from '../../components/status/StatusBadges'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { Select } from '../../components/ui/Select'
import { TableSkeleton } from '../../components/ui/Skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../../components/ui/Table'

type RoleFilter = 'tumu' | Role
type StatusFilter = 'tumu' | UserStatus

const STATUS_FILTERS: readonly StatusFilter[] = ['tumu', 'aktif', 'pasif']

const USER_CSV_COLUMNS: readonly CsvColumn<ManagedUser>[] = [
  { header: 'Kullanıcı Adı', value: (u) => u.username },
  { header: 'Ad Soyad', value: (u) => u.fullName },
  { header: 'Rol', value: (u) => ROLE_LABELS[u.role] },
  { header: 'Durum', value: (u) => USER_STATUS_LABELS[u.status] },
  { header: 'Son Giriş', value: (u) => (u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Hiç giriş yapmadı') },
  { header: 'Oluşturulma Zamanı', value: (u) => (u.createdAt ? formatDateTime(u.createdAt) : '') },
]

function matchesQuery(user: ManagedUser, query: string): boolean {
  if (!query) return true
  const needle = query.toLocaleLowerCase('tr-TR')
  return user.username.toLocaleLowerCase('tr-TR').includes(needle) || user.fullName.toLocaleLowerCase('tr-TR').includes(needle)
}

type Dialog = { kind: 'create' } | { kind: 'edit'; user: ManagedUser } | { kind: 'reset'; user: ManagedUser }

/** Yönetim — Kullanıcılar ve Roller (spec §3.19): yalnızca Yönetici. Silme yerine pasife alma (denetim izi korunur). */
export function UsersPage({ route }: { route: AppRoute }) {
  usePageTitle(route.title)
  const currentUser = useCurrentUser()
  const { revision } = useErpData()
  const { data, error, loading, reload } = useAsyncData(`kullanicilar:${revision}`, listUsers)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('q') ?? ''
  const roleParam = searchParams.get('rol')
  const roleFilter: RoleFilter = ROLES.includes(roleParam as Role) ? (roleParam as Role) : 'tumu'
  const statusParam = searchParams.get('durum')
  const statusFilter: StatusFilter = STATUS_FILTERS.includes(statusParam as StatusFilter) ? (statusParam as StatusFilter) : 'tumu'

  function updateParams(next: Partial<Record<'q' | 'rol' | 'durum', string>>) {
    const params = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(next)) {
      if (!value || value === 'tumu') params.delete(key)
      else params.set(key, value)
    }
    setSearchParams(params, { replace: true })
  }

  const all = useMemo(() => data ?? [], [data])
  const rows = all.filter(
    (u) =>
      matchesQuery(u, query.trim()) &&
      (roleFilter === 'tumu' || u.role === roleFilter) &&
      (statusFilter === 'tumu' || u.status === statusFilter),
  )
  const filtersActive = query.trim() !== '' || roleFilter !== 'tumu' || statusFilter !== 'tumu'
  const activeManagers = all.filter((u) => u.role === 'yonetici' && u.status === 'aktif').length

  function open(next: Dialog) {
    setNotice(null)
    setDialog(next)
  }

  let content
  if (data === undefined) {
    content = error ? (
      <QueryError title="Kullanıcılar yüklenemedi" message={error} onRetry={reload} />
    ) : (
      <TableSkeleton rows={6} columns={6} label="Kullanıcılar yükleniyor" />
    )
  } else if (rows.length === 0) {
    content = (
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filtersActive ? (
          <EmptyState
            icon={Search}
            title="Filtrelerle eşleşen kullanıcı yok"
            description="Arama metnini kısaltın veya rol ve durum filtrelerini Tümü yapın."
            action={
              <Button variant="secondary" icon={FilterX} onClick={() => setSearchParams({}, { replace: true })}>
                Filtreleri temizle
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Users}
            title="Henüz kullanıcı yok"
            description="Rol bazlı erişim için her çalışana ayrı hesap açın."
            action={
              <Button icon={UserPlus} onClick={() => open({ kind: 'create' })}>
                İlk kullanıcıyı oluştur
              </Button>
            }
          />
        )}
      </section>
    )
  } else {
    const props: ListProps = {
      rows,
      currentUsername: currentUser.username,
      onEdit: (user) => open({ kind: 'edit', user }),
      onReset: (user) => open({ kind: 'reset', user }),
    }
    content = (
      <>
        <UserCards {...props} />
        <div className="hidden md:block">
          <UserTable {...props} />
        </div>
      </>
    )
  }

  const roleCount = (role: Role) => all.filter((u) => u.role === role).length

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={route.title}
        description={route.description}
        actions={
          <>
            <Button icon={UserPlus} onClick={() => open({ kind: 'create' })} disabled={data === undefined}>
              Yeni Kullanıcı
            </Button>
            <CsvExportButton fileBase="kullanicilar" columns={USER_CSV_COLUMNS} rows={data ? rows : undefined} />
          </>
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end lg:gap-4">
        <SearchField
          label="Kullanıcı ara"
          placeholder="Kullanıcı adı veya ad soyad"
          value={query}
          onChange={(value) => updateParams({ q: value })}
        />
        {/* Telefon ve tablette 5 seçenekli grup taşmasın diye açılır liste; masaüstünde segmentli grup. */}
        <Select
          label="Rol"
          value={roleFilter}
          onChange={(event) => updateParams({ rol: event.target.value })}
          containerClassName="w-full md:w-60 lg:hidden"
        >
          <option value="tumu">Tüm roller ({all.length})</option>
          {ROLES.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]} ({roleCount(role)})
            </option>
          ))}
        </Select>
        <SegmentedControl<RoleFilter>
          label="Rol"
          value={roleFilter}
          onChange={(value) => updateParams({ rol: value })}
          className="hidden lg:flex"
          options={[
            { value: 'tumu', label: 'Tümü', count: data ? all.length : undefined },
            ...ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role], count: data ? roleCount(role) : undefined })),
          ]}
        />
        <SegmentedControl<StatusFilter>
          label="Durum"
          value={statusFilter}
          onChange={(value) => updateParams({ durum: value })}
          options={STATUS_FILTERS.map((value) => ({ value, label: value === 'tumu' ? 'Tümü' : USER_STATUS_LABELS[value] }))}
        />
      </div>

      {data && (
        <p className="-mt-2 text-sm text-slate-600 tabular-nums dark:text-slate-400" aria-live="polite">
          {filtersActive ? `${rows.length} kullanıcı gösteriliyor (toplam ${all.length}).` : `${all.length} kullanıcı listeleniyor.`}
          {` Aktif yönetici: ${activeManagers}.`}
          {loading && ' Güncelleniyor…'}
        </p>
      )}

      <div aria-live="polite">
        {notice && (
          <Alert
            tone="success"
            title="Kullanıcı kaydedildi."
            actions={
              <Button variant="ghost" size="sm" onClick={() => setNotice(null)}>
                Kapat
              </Button>
            }
          >
            {notice}
          </Alert>
        )}
      </div>

      {data && error && <StaleDataWarning message={error} onRetry={reload} />}
      {content}

      {data && (dialog?.kind === 'create' || dialog?.kind === 'edit') && (
        <UserFormModal
          user={dialog.kind === 'edit' ? dialog.user : undefined}
          users={data}
          currentUsername={currentUser.username}
          onClose={() => setDialog(null)}
          onSaved={(message) => {
            setDialog(null)
            setNotice(message)
          }}
        />
      )}
      {dialog?.kind === 'reset' && (
        <PasswordResetModal
          user={dialog.user}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setDialog(null)
            setNotice(message)
          }}
        />
      )}
    </div>
  )
}

interface ListProps {
  rows: readonly ManagedUser[]
  currentUsername: string
  onEdit: (user: ManagedUser) => void
  onReset: (user: ManagedUser) => void
}

function SelfBadge() {
  return (
    <Badge tone="sky" className="ml-2">
      Siz
    </Badge>
  )
}

function LastLogin({ user }: { user: ManagedUser }) {
  if (!user.lastLoginAt) return <span className="text-slate-500 dark:text-slate-400">Hiç giriş yapmadı</span>
  return <span className="tabular-nums">{formatDateTime(user.lastLoginAt)}</span>
}

function RowActions({ user, onEdit, onReset, stretch = false }: { user: ManagedUser; onEdit: ListProps['onEdit']; onReset: ListProps['onReset']; stretch?: boolean }) {
  return (
    <div className={stretch ? 'grid grid-cols-2 gap-2' : 'flex justify-end gap-1'}>
      <Button variant="ghost" size="sm" icon={Pencil} onClick={() => onEdit(user)}>
        Düzenle
        <span className="sr-only"> ({user.username})</span>
      </Button>
      <Button variant="ghost" size="sm" icon={KeyRound} onClick={() => onReset(user)}>
        Parolayı sıfırla
        <span className="sr-only"> ({user.username})</span>
      </Button>
    </div>
  )
}

function UserTable({ rows, currentUsername, onEdit, onReset }: ListProps) {
  return (
    <Table caption="Kullanıcılar" maxHeightClass="max-h-[70vh]">
      <TableHead>
        <tr>
          <TableHeaderCell>Kullanıcı Adı</TableHeaderCell>
          <TableHeaderCell>Ad Soyad</TableHeaderCell>
          <TableHeaderCell>Rol</TableHeaderCell>
          <TableHeaderCell>Durum</TableHeaderCell>
          <TableHeaderCell>Son Giriş</TableHeaderCell>
          <TableHeaderCell>Oluşturulma</TableHeaderCell>
          <TableHeaderCell>
            <span className="sr-only">Aksiyonlar</span>
          </TableHeaderCell>
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((user) => (
          <TableRow key={user.id} className={user.status === 'pasif' ? 'text-slate-500 dark:text-slate-400' : undefined}>
            <TableCell variant="code">
              {user.username}
              {user.username === currentUsername && <SelfBadge />}
            </TableCell>
            <TableCell className="min-w-44">{user.fullName}</TableCell>
            <TableCell variant="status">
              <RoleBadge role={user.role} />
            </TableCell>
            <TableCell variant="status">
              <ActiveBadge active={user.status === 'aktif'} />
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <LastLogin user={user} />
            </TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">{user.createdAt ? formatDateTime(user.createdAt) : '—'}</TableCell>
            <TableCell className="py-1">
              <RowActions user={user} onEdit={onEdit} onReset={onReset} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function UserCards({ rows, currentUsername, onEdit, onReset }: ListProps) {
  return (
    <ul className="flex flex-col gap-3 md:hidden" aria-label="Kullanıcılar">
      {rows.map((user) => (
        <li key={user.id} className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-xs text-slate-600 dark:text-slate-400">
                {user.username}
                {user.username === currentUsername && <SelfBadge />}
              </p>
              <p className="font-medium text-slate-900 dark:text-slate-100">{user.fullName}</p>
            </div>
            <ActiveBadge active={user.status === 'aktif'} />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div className="col-span-2">
              <dt className="text-slate-600 dark:text-slate-400">Rol</dt>
              <dd className="mt-0.5">
                <RoleBadge role={user.role} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Son giriş</dt>
              <dd className="mt-0.5">
                <LastLogin user={user} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-600 dark:text-slate-400">Oluşturulma</dt>
              <dd className="mt-0.5 tabular-nums">{user.createdAt ? formatDateTime(user.createdAt) : '—'}</dd>
            </div>
          </dl>
          <div className="mt-3 border-t border-slate-200 pt-2 dark:border-slate-800">
            <RowActions user={user} onEdit={onEdit} onReset={onReset} stretch />
          </div>
        </li>
      ))}
    </ul>
  )
}
