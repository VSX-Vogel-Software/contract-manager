import { useState, useRef, useEffect, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, gql } from '@apollo/client'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Loader2,
  Search,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Plus,
  Filter,
  FileSpreadsheet,
  AlertTriangle,
  Lock,
} from 'lucide-react'
import { usePersistedState } from '@/lib/usePersistedState'
import { usePersistedUrlParam, useUrlIntParam, useUrlParam } from '@/lib/useUrlParam'
import { useAuth } from '@/lib/auth'
import { formatDate, formatCurrency } from '@/lib/utils'
import { HelpVideoButton } from '@/components/HelpVideoButton'
import { MobileCard, MobileCardList } from '@/components/MobileCard'
import { MobileSortControl } from '@/components/MobileSortControl'

const CONTRACT_PRICE_INCREASES_QUERY = gql`
  query ContractPriceIncreases($year: Int!) {
    contractPriceIncreases(year: $year) {
      contractId
      contractName
      customerName
      currentArr
      previousArr
      arrDiff
      itemCount
    }
  }
`

interface PriceIncreaseDetail {
  contractId: string
  contractName: string
  customerName: string
  currentArr: string
  previousArr: string
  arrDiff: string
  itemCount: number
}

interface PriceIncreaseData {
  contractPriceIncreases: PriceIncreaseDetail[]
}

const CONTRACTS_QUERY = gql`
  query Contracts(
    $search: String
    $status: String
    $isNewBusiness: Boolean
    $dealWonYear: Int
    $page: Int
    $pageSize: Int
    $sortBy: String
    $sortOrder: String
  ) {
    contracts(
      search: $search
      status: $status
      isNewBusiness: $isNewBusiness
      dealWonYear: $dealWonYear
      page: $page
      pageSize: $pageSize
      sortBy: $sortBy
      sortOrder: $sortOrder
    ) {
      items {
        id
        name
        status
        startDate
        endDate
        dealWonDate
        updatedAt
        arr
        customer {
          id
          name
        }
      }
      totalCount
      page
      pageSize
      hasNextPage
      hasPreviousPage
    }
  }
`

interface Customer {
  id: string
  name: string
}

interface Contract {
  id: string
  name: string | null
  status: string
  startDate: string
  endDate: string | null
  dealWonDate: string | null
  updatedAt: string
  arr: string
  customer: Customer
}

interface ContractsData {
  contracts: {
    items: Contract[]
    totalCount: number
    page: number
    pageSize: number
    hasNextPage: boolean
    hasPreviousPage: boolean
  }
}

type SortField = 'name' | 'customer_name' | 'status' | 'start_date' | 'end_date' | 'arr' | 'updated_at'
type SortOrder = 'asc' | 'desc'

const PAGE_SIZE = 20

const CONTRACT_STATUSES = ['draft', 'active', 'paused', 'cancelled', 'ended', 'deleted'] as const
const SORT_FIELDS: readonly SortField[] = ['name', 'customer_name', 'status', 'start_date', 'end_date', 'arr', 'updated_at']
const SORT_ORDERS: readonly SortOrder[] = ['asc', 'desc']
// "all" steht in der URL fuer "alle Status", weil der Standard (ohne Parameter) "active" ist
const STATUS_URL_VALUES = ['all', ...CONTRACT_STATUSES] as const

export function ContractList() {
  const { t, i18n } = useTranslation()
  const { hasPermission } = useAuth()
  const canExport = hasPermission('contracts', 'export')
  const [searchParams, setSearchParams] = useSearchParams()
  // Suche, Status, Seite und Sortierung stehen in der URL (?q=&status=&page=&sort=&order=),
  // damit sich jede Ansicht als Link teilen laesst
  const [searchTerm, setSearchTerm] = useUrlParam<string>('q', '')
  const [searchInput, setSearchInput] = useState(searchTerm)
  const [statusParam, setStatusParam] = useUrlParam<string>('status', 'active', { allowed: STATUS_URL_VALUES })
  const statusFilter = statusParam === 'all' ? '' : statusParam
  const [page, setPage] = useUrlIntParam('page', 1)
  const [sortBy, setSortBy] = usePersistedUrlParam<SortField>('sort', 'contracts-sort-by', 'updated_at', {
    allowed: SORT_FIELDS,
  })
  const [sortOrder, setSortOrder] = usePersistedUrlParam<SortOrder>('order', 'contracts-sort-order', 'desc', {
    allowed: SORT_ORDERS,
  })

  // Zurueck/Vor im Browser aendert q - das Eingabefeld zieht nach
  useEffect(() => {
    setSearchInput(searchTerm)
  }, [searchTerm])
  const [showDates, setShowDates] = usePersistedState<boolean>('contracts-show-dates', false)
  const [piSortField, setPiSortField] = useState<'contractName' | 'customerName' | 'currentArr' | 'previousArr' | 'arrDiff'>('arrDiff')
  const [piSortOrder, setPiSortOrder] = useState<SortOrder>('desc')
  const [exporting, setExporting] = useState(false)
  const [tableOverflows, setTableOverflows] = useState(false)
  const tableRef = useRef<HTMLDivElement>(null)

  const isNewBusinessFilter = searchParams.get('newBusiness') === 'true'
  const dealWonYearFilter = searchParams.get('wonYear') ? parseInt(searchParams.get('wonYear')!) : null

  const isPriceIncreaseFilter = searchParams.get('priceIncrease') === 'true'
  const priceIncreaseYear = searchParams.get('year') ? parseInt(searchParams.get('year')!) : null

  const clearNewBusinessFilter = () => {
    const next = new URLSearchParams(searchParams)
    next.delete('newBusiness')
    next.delete('wonYear')
    setSearchParams(next)
  }

  const clearPriceIncreaseFilter = () => {
    const next = new URLSearchParams(searchParams)
    next.delete('priceIncrease')
    next.delete('year')
    setSearchParams(next)
  }

  const { data, loading, error } = useQuery<ContractsData>(CONTRACTS_QUERY, {
    variables: {
      search: searchTerm || null,
      status: statusFilter || null,
      isNewBusiness: isNewBusinessFilter || null,
      dealWonYear: dealWonYearFilter,
      page,
      pageSize: PAGE_SIZE,
      sortBy,
      sortOrder,
    },
  })

  const { data: priceIncreaseData } = useQuery<PriceIncreaseData>(CONTRACT_PRICE_INCREASES_QUERY, {
    variables: { year: priceIncreaseYear! },
    skip: !isPriceIncreaseFilter || !priceIncreaseYear,
  })

  const priceIncreaseMap = new Map<string, PriceIncreaseDetail>()
  if (priceIncreaseData?.contractPriceIncreases) {
    for (const pi of priceIncreaseData.contractPriceIncreases) {
      priceIncreaseMap.set(pi.contractId, pi)
    }
  }

  const checkOverflow = useCallback(() => {
    const el = tableRef.current
    if (el) {
      setTableOverflows(el.scrollWidth > el.clientWidth)
    }
  }, [])

  useEffect(() => {
    checkOverflow()
    window.addEventListener('resize', checkOverflow)
    return () => window.removeEventListener('resize', checkOverflow)
  }, [checkOverflow])

  useEffect(() => {
    checkOverflow()
  }, [showDates, isPriceIncreaseFilter, loading, checkOverflow])

  const getStatusBadgeClass = (status: string) => {
    switch (status) {
      case 'active':
        return 'bg-green-100 text-green-800'
      case 'draft':
        return 'bg-yellow-100 text-yellow-800'
      case 'paused':
        return 'bg-blue-100 text-blue-800'
      case 'cancelled':
        return 'bg-red-100 text-red-800'
      case 'ended':
        return 'bg-gray-100 text-gray-800'
      case 'deleted':
        return 'bg-gray-200 text-gray-500 line-through'
      default:
        return 'bg-gray-100 text-gray-800'
    }
  }

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setSearchTerm(searchInput.trim())
    setPage(1)
  }

  const handleStatusFilter = (status: string) => {
    setStatusParam(status === '' ? 'all' : status)
    setPage(1)
  }

  const applySort = (field: SortField, order: SortOrder) => {
    setSortBy(field)
    setSortOrder(order)
    setPage(1)
  }

  const handleSort = (field: SortField) => {
    if (sortBy === field) {
      applySort(field, sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      applySort(field, 'asc')
    }
  }

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortBy !== field) {
      return <ArrowUpDown className="ml-1 h-4 w-4 text-gray-400" />
    }
    return sortOrder === 'asc' ? (
      <ArrowUp className="ml-1 h-4 w-4" />
    ) : (
      <ArrowDown className="ml-1 h-4 w-4" />
    )
  }

  const handleExport = async () => {
    setExporting(true)
    try {
      const token = localStorage.getItem('auth_token')
      const response = await fetch(
        `/api/contracts/export/?language=${i18n.language}`,
        { headers: { Authorization: `Bearer ${token}` } }
      )
      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Export failed')
      }
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'contracts-export.xlsx'
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
    } catch (err) {
      console.error('Export error:', err)
    } finally {
      setExporting(false)
    }
  }

  const contractsData = data?.contracts
  const contracts = contractsData?.items || []
  const priceIncreaseContracts = [...(priceIncreaseData?.contractPriceIncreases ?? [])].sort((a, b) => {
    const field = piSortField
    let cmp: number
    if (field === 'contractName' || field === 'customerName') {
      cmp = a[field].localeCompare(b[field])
    } else {
      cmp = parseFloat(a[field]) - parseFloat(b[field])
    }
    return piSortOrder === 'asc' ? cmp : -cmp
  })
  const displayContracts = isPriceIncreaseFilter ? [] : contracts
  const totalCount = isPriceIncreaseFilter
    ? priceIncreaseContracts.length
    : contractsData?.totalCount || 0
  const totalPages = isPriceIncreaseFilter ? 1 : Math.ceil(totalCount / PAGE_SIZE)

  return (
    <div>
      {tableOverflows && (
        // Unter md zeigen Karten statt Tabelle - der Hinweis gilt dort nicht
        <div className="mb-4 hidden items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800 md:flex">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" />
          {t('contracts.tableOverflowWarning')}
        </div>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold">{t('contracts.title')}</h1>
        <div className="flex flex-wrap items-center gap-2 sm:gap-4">
          {!loading && (
            <span className="text-sm text-gray-500">
              {totalCount} {t('contracts.total')}
            </span>
          )}
          <HelpVideoButton />
          <button
            onClick={handleExport}
            disabled={exporting || !canExport}
            title={!canExport ? t('contracts.exportNoPermission') : undefined}
            className="inline-flex items-center gap-2 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="export-contracts-button"
          >
            {!canExport ? (
              <Lock className="h-4 w-4" />
            ) : exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-4 w-4" />
            )}
            {exporting ? t('contracts.exporting') : t('contracts.exportExcel')}
          </button>
          <Link
            to="/contracts/new"
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            {t('contracts.newContract')}
          </Link>
        </div>
      </div>

      {/* Search and Filter */}
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <form onSubmit={handleSearch} className="w-full flex-1 sm:w-auto">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('contracts.searchPlaceholder')}
              className="w-full rounded-md border border-gray-300 py-2 pl-10 pr-4 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </form>

        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Filter className="h-4 w-4 text-gray-400" />
          <select
            value={statusFilter}
            onChange={(e) => handleStatusFilter(e.target.value)}
            className="min-w-0 flex-1 rounded-md border border-gray-300 py-2 pl-3 pr-8 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 sm:flex-none"
          >
            <option value="">{t('contracts.allStatuses')}</option>
            {CONTRACT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`contracts.status.${status}`)}
              </option>
            ))}
          </select>
          <button
            onClick={() => setShowDates(!showDates)}
            className={`rounded-md border px-3 py-2 text-sm font-medium transition-colors ${
              showDates
                ? 'border-blue-300 bg-blue-50 text-blue-700'
                : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            {t('contracts.showDates')}
          </button>
        </div>

        {isNewBusinessFilter && (
          <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-3 py-1 text-xs font-medium text-blue-800">
            {t('forecasts.newBusiness.title')} {dealWonYearFilter || ''}
            <button onClick={clearNewBusinessFilter} className="ml-1 hover:text-blue-600">&times;</button>
          </span>
        )}

        {isPriceIncreaseFilter && (
          <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-3 py-1 text-xs font-medium text-blue-800">
            {t('contracts.priceIncreaseBadge')} {priceIncreaseYear || ''}
            <button onClick={clearPriceIncreaseFilter} className="ml-1 hover:text-blue-600">&times;</button>
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
        </div>
      ) : error ? (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4">
          <p className="text-red-600">{error.message}</p>
        </div>
      ) : (isPriceIncreaseFilter ? priceIncreaseContracts.length : displayContracts.length) === 0 ? (
        <div className="mt-8 text-center">
          <p className="text-gray-600">{t('contracts.noContracts')}</p>
          <Link
            to="/contracts/new"
            className="mt-4 inline-flex items-center gap-2 text-blue-600 hover:text-blue-700"
          >
            <Plus className="h-4 w-4" />
            {t('contracts.createFirst')}
          </Link>
        </div>
      ) : (
        <>
          {isPriceIncreaseFilter ? (
            <MobileSortControl<typeof piSortField>
              className="mt-4"
              options={[
                { value: 'contractName', label: t('contracts.form.name') },
                { value: 'customerName', label: t('contracts.customer') },
                { value: 'currentArr', label: t('contracts.arr') },
                { value: 'previousArr', label: t('contracts.previousArr') },
                { value: 'arrDiff', label: t('contracts.arrDiff') },
              ]}
              sortBy={piSortField}
              sortOrder={piSortOrder}
              onSortByChange={setPiSortField}
              onSortOrderChange={setPiSortOrder}
            />
          ) : (
            <MobileSortControl<SortField>
              className="mt-4"
              options={[
                { value: 'name', label: t('contracts.form.name') },
                { value: 'customer_name', label: t('contracts.customer') },
                { value: 'status', label: t('contracts.statusLabel') },
                { value: 'start_date', label: t('contracts.startDate') },
                { value: 'end_date', label: t('contracts.endDate') },
                { value: 'arr', label: t('contracts.arr') },
                { value: 'updated_at', label: t('contracts.updatedAt') },
              ]}
              sortBy={sortBy}
              sortOrder={sortOrder}
              onSortByChange={(field) => applySort(field, sortOrder)}
              onSortOrderChange={(order) => applySort(sortBy, order)}
            />
          )}
          <MobileCardList className="mt-4" data-testid="contracts-cards">
            {isPriceIncreaseFilter
              ? priceIncreaseContracts.map((pi) => (
                  <MobileCard
                    key={pi.contractId}
                    to={`/contracts/${pi.contractId}`}
                    data-testid={`contract-card-${pi.contractId}`}
                    title={pi.contractName || '-'}
                    subtitle={pi.customerName}
                    meta={`${t('contracts.previousArr')}: ${formatCurrency(pi.previousArr)}`}
                    amount={
                      <span>
                        {formatCurrency(pi.currentArr)}{' '}
                        <span className="text-emerald-600">+{formatCurrency(pi.arrDiff)}</span>
                      </span>
                    }
                  />
                ))
              : displayContracts.map((contract) => (
                  <MobileCard
                    key={contract.id}
                    to={`/contracts/${contract.id}`}
                    data-testid={`contract-card-${contract.id}`}
                    title={contract.name || '-'}
                    badge={
                      <span
                        className={`inline-flex rounded-full px-2 text-xs font-semibold leading-5 ${getStatusBadgeClass(
                          contract.status
                        )}`}
                      >
                        {t(`contracts.status.${contract.status}`)}
                      </span>
                    }
                    meta={
                      showDates
                        ? `${formatDate(contract.startDate)} – ${formatDate(contract.endDate)}`
                        : `${t('contracts.updatedAt')}: ${formatDate(contract.updatedAt)}`
                    }
                    amount={
                      <span className={contract.arr && parseFloat(contract.arr) < 0 ? 'text-red-600' : undefined}>
                        {formatCurrency(contract.arr)}
                      </span>
                    }
                    actions={
                      <Link
                        to={`/customers/${contract.customer.id}`}
                        className="text-sm text-blue-600 hover:text-blue-800"
                        data-testid={`contract-card-customer-link-${contract.id}`}
                      >
                        {t('contracts.customer')}: {contract.customer.name}
                      </Link>
                    }
                  />
                ))}
          </MobileCardList>
          <div ref={tableRef} className="mt-4 hidden overflow-x-auto rounded-lg border md:block">
            <table className="table-sticky-first min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                {isPriceIncreaseFilter ? (
                  <tr>
                    {([
                      ['contractName', t('contracts.form.name')],
                      ['customerName', t('contracts.customer')],
                      ['currentArr', t('contracts.arr')],
                      ['previousArr', t('contracts.previousArr')],
                      ['arrDiff', t('contracts.arrDiff')],
                    ] as const).map(([field, label]) => (
                      <th
                        key={field}
                        className="cursor-pointer px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 hover:bg-gray-100"
                        onClick={() => {
                          if (piSortField === field) {
                            setPiSortOrder(piSortOrder === 'asc' ? 'desc' : 'asc')
                          } else {
                            setPiSortField(field)
                            setPiSortOrder(field === 'contractName' || field === 'customerName' ? 'asc' : 'desc')
                          }
                        }}
                      >
                        <div className="flex items-center">
                          {label}
                          {piSortField === field ? (
                            piSortOrder === 'asc' ? <ArrowUp className="ml-1 h-4 w-4" /> : <ArrowDown className="ml-1 h-4 w-4" />
                          ) : (
                            <ArrowUpDown className="ml-1 h-4 w-4 text-gray-400" />
                          )}
                        </div>
                      </th>
                    ))}
                  </tr>
                ) : (
                  <tr>
                    <th
                      className="cursor-pointer px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 hover:bg-gray-100"
                      onClick={() => handleSort('name')}
                    >
                      <div className="flex items-center">
                        {t('contracts.form.name')}
                        <SortIcon field="name" />
                      </div>
                    </th>
                    <th
                      className="cursor-pointer px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 hover:bg-gray-100"
                      onClick={() => handleSort('customer_name')}
                    >
                      <div className="flex items-center">
                        {t('contracts.customer')}
                        <SortIcon field="customer_name" />
                      </div>
                    </th>
                    <th
                      className="cursor-pointer px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 hover:bg-gray-100"
                      onClick={() => handleSort('status')}
                    >
                      <div className="flex items-center">
                        {t('contracts.statusLabel')}
                        <SortIcon field="status" />
                      </div>
                    </th>
                    {showDates && (
                      <>
                        <th
                          className="cursor-pointer px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 hover:bg-gray-100"
                          onClick={() => handleSort('start_date')}
                        >
                          <div className="flex items-center">
                            {t('contracts.startDate')}
                            <SortIcon field="start_date" />
                          </div>
                        </th>
                        <th
                          className="cursor-pointer px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 hover:bg-gray-100"
                          onClick={() => handleSort('end_date')}
                        >
                          <div className="flex items-center">
                            {t('contracts.endDate')}
                            <SortIcon field="end_date" />
                          </div>
                        </th>
                      </>
                    )}
                    <th
                      className="cursor-pointer px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 hover:bg-gray-100"
                      onClick={() => handleSort('arr')}
                    >
                      <div className="flex items-center">
                        {t('contracts.arr')}
                        <SortIcon field="arr" />
                      </div>
                    </th>
                    <th
                      className="cursor-pointer px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 hover:bg-gray-100"
                      onClick={() => handleSort('updated_at')}
                    >
                      <div className="flex items-center">
                        {t('contracts.updatedAt')}
                        <SortIcon field="updated_at" />
                      </div>
                    </th>
                  </tr>
                )}
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white" data-testid="contracts-table-body">
                {isPriceIncreaseFilter ? (
                  priceIncreaseContracts.map((pi) => (
                    <tr key={pi.contractId} className="hover:bg-gray-50" data-testid={`contract-row-${pi.contractId}`}>
                      <td className="whitespace-nowrap px-6 py-4">
                        <Link
                          to={`/contracts/${pi.contractId}`}
                          className="font-medium text-blue-600 hover:text-blue-800"
                          data-testid={`contract-link-${pi.contractId}`}
                        >
                          {pi.contractName || '-'}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-900">
                        {pi.customerName}
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-sm font-medium text-gray-900">
                        {formatCurrency(pi.currentArr)}
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-500">
                        {formatCurrency(pi.previousArr)}
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-sm font-medium text-emerald-600">
                        +{formatCurrency(pi.arrDiff)}
                      </td>
                    </tr>
                  ))
                ) : (
                  displayContracts.map((contract) => (
                    <tr key={contract.id} className="hover:bg-gray-50" data-testid={`contract-row-${contract.id}`}>
                      <td className="whitespace-nowrap px-6 py-4">
                        <Link
                          to={`/contracts/${contract.id}`}
                          className="font-medium text-blue-600 hover:text-blue-800"
                          data-testid={`contract-link-${contract.id}`}
                        >
                          {contract.name || '-'}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-900">
                        <Link
                          to={`/customers/${contract.customer.id}`}
                          className="text-blue-600 hover:text-blue-800"
                          data-testid={`contract-customer-link-${contract.id}`}
                        >
                          {contract.customer.name}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-6 py-4">
                        <span
                          className={`inline-flex rounded-full px-2 text-xs font-semibold leading-5 ${getStatusBadgeClass(
                            contract.status
                          )}`}
                        >
                          {t(`contracts.status.${contract.status}`)}
                        </span>
                      </td>
                      {showDates && (
                        <>
                          <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-500">
                            {formatDate(contract.startDate)}
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-500">
                            {formatDate(contract.endDate)}
                          </td>
                        </>
                      )}
                      <td className={`whitespace-nowrap px-6 py-4 text-sm font-medium ${contract.arr && parseFloat(contract.arr) < 0 ? 'text-red-600' : 'text-gray-900'}`}>
                        {formatCurrency(contract.arr)}
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-500">
                        {formatDate(contract.updatedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {!isPriceIncreaseFilter && totalPages > 1 && (
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-gray-500">
                {t('common.pagination.showing', {
                  from: (page - 1) * PAGE_SIZE + 1,
                  to: Math.min(page * PAGE_SIZE, totalCount),
                  total: totalCount,
                })}
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage(page - 1)}
                  disabled={!contractsData?.hasPreviousPage}
                  className="inline-flex items-center rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ChevronLeft className="h-4 w-4" />
                  {t('common.pagination.previous')}
                </button>
                <span className="text-sm text-gray-500">
                  {t('common.pagination.page', { page, totalPages })}
                </span>
                <button
                  onClick={() => setPage(page + 1)}
                  disabled={!contractsData?.hasNextPage}
                  className="inline-flex items-center rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t('common.pagination.next')}
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
