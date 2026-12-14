import { useState, useEffect, useMemo, useCallback } from 'react'
import './App.css'

/* =========================================================
   CONFIGURATION
   ========================================================= */

const API_BASE = 'https://api.coingecko.com/api/v3'
const API_KEY = import.meta.env.VITE_COINGECKO_API_KEY
const PER_PAGE = 25
const MAX_PAGES = 10
const REFRESH_MS = 60_000

const CURRENCIES = ['usd', 'eur', 'gbp', 'ngn', 'jpy']

const TIMEFRAMES = [
  { label: '24H', days: 1 },
  { label: '7D', days: 7 },
  { label: '30D', days: 30 },
  { label: '90D', days: 90 },
  { label: '1Y', days: 365 },
]

const COLUMNS = [
  { key: 'market_cap_rank', label: '#', className: 'col-rank' },
  { key: null, label: 'Coin' },
  { key: 'current_price', label: 'Price', align: 'num' },
  { key: 'price_change_percentage_1h_in_currency', label: '1h', align: 'num', className: 'hide-sm' },
  { key: 'price_change_percentage_24h_in_currency', label: '24h', align: 'num' },
  { key: 'price_change_percentage_7d_in_currency', label: '7d', align: 'num', className: 'hide-sm' },
  { key: 'market_cap', label: 'Market Cap', align: 'num', className: 'hide-md' },
  { key: 'total_volume', label: 'Volume (24h)', align: 'num', className: 'hide-md' },
  { key: null, label: 'Last 7 Days', className: 'hide-sm' },
]

/* =========================================================
   FORMATTERS & HELPERS
   ========================================================= */

const apiFetch = async (path, signal) => {
  const res = await fetch(`${API_BASE}${path}`, {
    signal,
    headers: API_KEY ? { 'x-cg-demo-api-key': API_KEY } : undefined,
  })
  if (res.status === 429) {
    throw new Error('Rate limit reached. Please wait a minute and try again.')
  }
  if (!res.ok) {
    throw new Error(`Request failed with status ${res.status}.`)
  }
  return res.json()
}

const formatPrice = (value, currency) => {
  if (value == null) return '—'
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: 2,
    maximumFractionDigits: value < 1 ? 6 : 2,
  }).format(value)
}

const formatCompact = (value, currency) => {
  if (value == null) return '—'
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency.toUpperCase(),
    notation: 'compact',
    maximumFractionDigits: 2,
  }).format(value)
}

const formatNumber = (value) => {
  if (value == null) return '—'
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)
}

const formatPercent = (value) => {
  if (value == null) return '—'
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`
}

const formatDate = (iso) => {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

const trendClass = (value) => (value == null ? 'neutral' : value >= 0 ? 'up' : 'down')

const stripHtml = (html = '') =>
  html.replace(/<[^>]*>/g, '').replace(/&[a-z#0-9]+;/gi, ' ').trim()

/* =========================================================
   CUSTOM HOOKS
   ========================================================= */

function useStoredState(key, initialValue) {
  const [value, setValue] = useState(() => {
    try {
      const saved = localStorage.getItem(key)
      return saved ? JSON.parse(saved) : initialValue
    } catch {
      return initialValue
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      /* storage may be unavailable (private mode) — fail silently */
    }
  }, [key, value])

  return [value, setValue]
}

/** Fetches a page of market data, or specific coins when `ids` is provided. */
function useMarketList({ currency, page, ids, tick }) {
  const [state, setState] = useState({ data: [], loading: true, error: null, updatedAt: null })
  const idsKey = ids ? ids.join(',') : null

  useEffect(() => {
    if (idsKey === '') {
      setState({ data: [], loading: false, error: null, updatedAt: null })
      return
    }

    const controller = new AbortController()
    const scope = idsKey
      ? `&ids=${idsKey}&per_page=250`
      : `&per_page=${PER_PAGE}&page=${page}`

    setState((s) => ({ ...s, loading: true }))

    apiFetch(
      `/coins/markets?vs_currency=${currency}&order=market_cap_desc&sparkline=true` +
        `&price_change_percentage=1h,24h,7d${scope}`,
      controller.signal
    )
      .then((data) => setState({ data, loading: false, error: null, updatedAt: new Date() }))
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setState((s) => ({ ...s, loading: false, error: err.message }))
        }
      })

    return () => controller.abort()
  }, [currency, page, idsKey, tick])

  return state
}

function useGlobal(tick) {
  const [global, setGlobal] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    apiFetch('/global', controller.signal)
      .then((json) => setGlobal(json.data))
      .catch(() => {})
    return () => controller.abort()
  }, [tick])

  return global
}

function useTrending(tick) {
  const [trending, setTrending] = useState([])

  useEffect(() => {
    const controller = new AbortController()
    apiFetch('/search/trending', controller.signal)
      .then((json) => setTrending(json.coins ?? []))
      .catch(() => {})
    return () => controller.abort()
  }, [tick])

  return trending
}

function useSearch(query) {
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)

  useEffect(() => {
    const term = query.trim()
    if (!term) {
      setResults([])
      setSearching(false)
      return
    }

    const controller = new AbortController()
    setSearching(true)

    const timer = setTimeout(() => {
      apiFetch(`/search?query=${encodeURIComponent(term)}`, controller.signal)
        .then((json) => setResults((json.coins ?? []).slice(0, 8)))
        .catch(() => setResults([]))
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false)
        })
    }, 400)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  return { results, searching }
}

function useCoinDetail(coinId, currency, days) {
  const [state, setState] = useState({ info: null, chart: null, loading: false, error: null })

  useEffect(() => {
    if (!coinId) return
    const controller = new AbortController()

    setState((s) => ({ ...s, loading: true, error: null }))

    Promise.all([
      apiFetch(
        `/coins/${coinId}?localization=false&tickers=false&community_data=false&developer_data=false&sparkline=false`,
        controller.signal
      ),
      apiFetch(
        `/coins/${coinId}/market_chart?vs_currency=${currency}&days=${days}`,
        controller.signal
      ),
    ])
      .then(([info, chart]) => setState({ info, chart, loading: false, error: null }))
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setState((s) => ({ ...s, loading: false, error: err.message }))
        }
      })

    return () => controller.abort()
  }, [coinId, currency, days])

  return state
}

/* =========================================================
   SMALL VISUAL COMPONENTS
   ========================================================= */

function Sparkline({ data, positive }) {
  if (!data || data.length < 2) return null

  const width = 120
  const height = 40
  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min || 1

  const path = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * width
      const y = height - ((v - min) / range) * height
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  return (
    <svg className="sparkline" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
      <path
        d={path}
        fill="none"
        strokeWidth="1.8"
        vectorEffect="non-scaling-stroke"
        style={{ stroke: positive ? 'var(--green)' : 'var(--red)' }}
      />
    </svg>
  )
}

function PriceChart({ points, positive }) {
  if (!points || points.length < 2) {
    return <div className="chart-empty">No chart data available for this range.</div>
  }

  const width = 800
  const height = 300
  const pad = 12
  const values = points.map((p) => p[1])
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1

  const coords = points.map((p, i) => ({
    x: (i / (points.length - 1)) * width,
    y: height - pad - ((p[1] - min) / range) * (height - pad * 2),
  }))

  const line = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ')
  const area = `${line} L${width},${height} L0,${height} Z`
  const color = positive ? 'var(--green)' : 'var(--red)'

  return (
    <svg
      className="price-chart"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="Price history chart"
    >
      <defs>
        <linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" style={{ stopColor: color, stopOpacity: 0.35 }} />
          <stop offset="100%" style={{ stopColor: color, stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <path d={area} style={{ fill: 'url(#chartFill)' }} />
      <path
        d={line}
        fill="none"
        strokeWidth="2.5"
        vectorEffect="non-scaling-stroke"
        style={{ stroke: color }}
      />
    </svg>
  )
}

function SkeletonRows() {
  return (
    <div className="skeleton-list">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="skeleton-row" />
      ))}
    </div>
  )
}

/* =========================================================
   HEADER
   ========================================================= */

function SearchBox({ query, onQuery, results, searching, onSelect }) {
  const [focused, setFocused] = useState(false)
  const showDropdown = focused && query.trim().length > 0

  return (
    <div className="search" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
      <span className="search-icon">⌕</span>
      <input
        className="search-input"
        type="text"
        placeholder="Search any coin (e.g. Solana)"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        aria-label="Search cryptocurrencies"
      />

      {showDropdown && (
        <div className="search-results" onMouseDown={(e) => e.preventDefault()}>
          {searching && <div className="search-empty">Searching…</div>}
          {!searching && results.length === 0 && (
            <div className="search-empty">No coins matched “{query.trim()}”</div>
          )}
          {!searching &&
            results.map((coin) => (
              <button
                key={coin.id}
                className="search-item"
                onClick={() => {
                  onSelect(coin.id)
                  onQuery('')
                }}
              >
                <img src={coin.thumb} alt="" />
                <span>{coin.name}</span>
                <span className="symbol">{coin.symbol}</span>
                {coin.market_cap_rank && <span className="rank-badge">#{coin.market_cap_rank}</span>}
              </button>
            ))}
        </div>
      )}
    </div>
  )
}

function Header({ currency, onCurrency, theme, onToggleTheme, query, onQuery, results, searching, onSelect }) {
  return (
    <header className="header">
      <div className="header-inner">
        <div className="brand">
          <div className="brand-mark">◈</div>
          <span className="brand-name">
            Coin<span>Pulse</span>
          </span>
        </div>

        <SearchBox
          query={query}
          onQuery={onQuery}
          results={results}
          searching={searching}
          onSelect={onSelect}
        />

        <div className="header-actions">
          <select
            className="pill-select"
            value={currency}
            onChange={(e) => onCurrency(e.target.value)}
            aria-label="Select currency"
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c.toUpperCase()}
              </option>
            ))}
          </select>

          <button
            className="icon-btn"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? '☀' : '☾'}
          </button>
        </div>
      </div>
    </header>
  )
}

/* =========================================================
   HERO & GLOBAL STATS
   ========================================================= */

function Hero({ loading, updatedAt, onRefresh }) {
  return (
    <section className="hero">
      <div>
        <span className="eyebrow">Live market data</span>
        <h1>
          Track every move in the <span className="gradient-text">crypto market</span>
        </h1>
        <p>
          Real-time prices, market capitalisation, trending coins and interactive charts for the
          world’s leading digital assets.
        </p>
      </div>

      <div className="hero-meta">
        <span className="live-dot" />
        <span>{loading ? 'Updating…' : `Updated ${updatedAt ? updatedAt.toLocaleTimeString() : '—'}`}</span>
        <button className="btn ghost small" onClick={onRefresh}>
          <span className={loading ? 'spin' : ''}>↻</span> Refresh
        </button>
      </div>
    </section>
  )
}

function GlobalStats({ global, currency }) {
  const cap = global?.total_market_cap?.[currency]
  const volume = global?.total_volume?.[currency]
  const capChange = global?.market_cap_change_percentage_24h_usd
  const dominance = global?.market_cap_percentage ?? {}

  const stats = [
    {
      label: 'Total Market Cap',
      value: formatCompact(cap, currency),
      sub: <span className={`change ${trendClass(capChange)}`}>{formatPercent(capChange)} (24h)</span>,
    },
    {
      label: '24h Trading Volume',
      value: formatCompact(volume, currency),
      sub: 'Across all exchanges',
    },
    {
      label: 'Bitcoin Dominance',
      value: dominance.btc != null ? `${dominance.btc.toFixed(1)}%` : '—',
      sub: 'Share of total market cap',
    },
    {
      label: 'Ethereum Dominance',
      value: dominance.eth != null ? `${dominance.eth.toFixed(1)}%` : '—',
      sub: 'Share of total market cap',
    },
    {
      label: 'Active Cryptocurrencies',
      value: formatNumber(global?.active_cryptocurrencies),
      sub: `${formatNumber(global?.markets)} markets tracked`,
    },
  ]

  return (
    <section className="stats-grid">
      {stats.map((stat) => (
        <div key={stat.label} className="stat-card">
          <div className="stat-label">{stat.label}</div>
          <div className="stat-value">{stat.value}</div>
          <div className="stat-sub">{stat.sub}</div>
        </div>
      ))}
    </section>
  )
}

/* =========================================================
   TRENDING
   ========================================================= */

function Trending({ items, onSelect }) {
  if (!items.length) return null

  return (
    <section className="card">
      <div className="section-head">
        <h3>🔥 Trending now</h3>
        <span>Most searched coins in the last 24 hours</span>
      </div>

      <div className="trending-row">
        {items.map(({ item }) => {
          const change = item.data?.price_change_percentage_24h?.usd
          return (
            <button key={item.id} className="trend-chip" onClick={() => onSelect(item.id)}>
              <img src={item.thumb} alt="" />
              <div style={{ textAlign: 'left' }}>
                <strong>{item.name}</strong>
                <div className="symbol">{item.symbol}</div>
              </div>
              {change != null && (
                <span className={`change ${trendClass(change)}`}>{formatPercent(change)}</span>
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
}

/* =========================================================
   CONVERTER & MOVERS
   ========================================================= */

function Converter({ coins, currency }) {
  const [coinId, setCoinId] = useState('bitcoin')
  const [amount, setAmount] = useState('1')

  const coin = coins.find((c) => c.id === coinId) ?? coins[0]
  const numeric = parseFloat(amount)
  const total = coin && !Number.isNaN(numeric) ? numeric * coin.current_price : null

  return (
    <section className="card">
      <div className="section-head">
        <h3>Crypto Converter</h3>
        <span>Uses live prices</span>
      </div>

      <label className="field">
        <span>Amount</span>
        <input
          className="input"
          type="number"
          min="0"
          step="any"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>

      <div className="quick-amounts">
        {[0.1, 1, 5, 10, 100].map((v) => (
          <button key={v} className="chip" onClick={() => setAmount(String(v))}>
            {v}
          </button>
        ))}
      </div>

      <label className="field">
        <span>Coin</span>
        <select
          className="input"
          value={coin?.id ?? ''}
          onChange={(e) => setCoinId(e.target.value)}
        >
          {coins.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.symbol.toUpperCase()})
            </option>
          ))}
        </select>
      </label>

      <div className="converter-result">
        <span>
          {amount || 0} {coin?.symbol.toUpperCase()} equals
        </span>
        <strong>{formatPrice(total, currency)}</strong>
      </div>
    </section>
  )
}

function Movers({ rows, currency, onSelect }) {
  const valid = rows.filter((r) => r.price_change_percentage_24h_in_currency != null)
  const sorted = [...valid].sort(
    (a, b) => b.price_change_percentage_24h_in_currency - a.price_change_percentage_24h_in_currency
  )
  const gainers = sorted.slice(0, 4)
  const losers = sorted.slice(-4).reverse()

  const renderList = (list) =>
    list.map((coin) => (
      <button key={coin.id} className="mover-item" onClick={() => onSelect(coin.id)}>
        <img src={coin.image} alt="" />
        <strong>{coin.name}</strong>
        <span className={`change ${trendClass(coin.price_change_percentage_24h_in_currency)}`}>
          {formatPercent(coin.price_change_percentage_24h_in_currency)}
        </span>
      </button>
    ))

  return (
    <section className="card">
      <div className="section-head">
        <h3>Top Movers (24h)</h3>
        <span>{formatPrice(valid.length ? null : null, currency) && 'Current page'}</span>
      </div>
      <div className="mover-list">
        <div>
          <h4>▲ Gainers</h4>
          {renderList(gainers)}
        </div>
        <div>
          <h4>▼ Losers</h4>
          {renderList(losers)}
        </div>
      </div>
    </section>
  )
}

/* =========================================================
   MARKET TABLE
   ========================================================= */

function MarketTable({ rows, loading, error, onRetry, sort, onSort, currency, watchlist, onToggleWatch, onSelect, view }) {
  if (error) {
    return (
      <div className="state-card error">
        <p>⚠ {error}</p>
        <button className="btn small" onClick={onRetry}>
          Try again
        </button>
      </div>
    )
  }

  if (loading && rows.length === 0) return <SkeletonRows />

  if (!rows.length) {
    return (
      <div className="state-card">
        <p>
          {view === 'watchlist'
            ? 'Your watchlist is empty. Click the ★ next to any coin to track it here.'
            : 'No coins to display right now.'}
        </p>
      </div>
    )
  }

  return (
    <div className={`table-wrap ${loading ? 'is-loading' : ''}`}>
      <table className="market-table">
        <thead>
          <tr>
            {COLUMNS.map((col) => {
              const sortable = Boolean(col.key)
              const active = sortable && sort.key === col.key
              return (
                <th
                  key={col.label}
                  className={[col.className, col.align, sortable ? 'sortable' : ''].filter(Boolean).join(' ')}
                  onClick={sortable ? () => onSort(col.key) : undefined}
                >
                  {col.label}
                  {active && <span className="sort-arrow">{sort.dir === 1 ? '▲' : '▼'}</span>}
                </th>
              )
            })}
          </tr>
        </thead>

        <tbody>
          {rows.map((coin) => {
            const isWatched = watchlist.includes(coin.id)
            const sevenDayPositive = (coin.price_change_percentage_7d_in_currency ?? 0) >= 0

            return (
              <tr key={coin.id} onClick={() => onSelect(coin.id)}>
                <td className="col-rank">
                  <button
                    className={`star ${isWatched ? 'active' : ''}`}
                    aria-label={isWatched ? 'Remove from watchlist' : 'Add to watchlist'}
                    onClick={(e) => {
                      e.stopPropagation()
                      onToggleWatch(coin.id)
                    }}
                  >
                    {isWatched ? '★' : '☆'}
                  </button>
                  {coin.market_cap_rank ?? '—'}
                </td>

                <td>
                  <div className="coin-cell">
                    <img src={coin.image} alt="" loading="lazy" />
                    <div>
                      <strong>{coin.name}</strong>
                      <span className="symbol">{coin.symbol}</span>
                    </div>
                  </div>
                </td>

                <td className="num">{formatPrice(coin.current_price, currency)}</td>

                <td className={`num hide-sm change ${trendClass(coin.price_change_percentage_1h_in_currency)}`}>
                  {formatPercent(coin.price_change_percentage_1h_in_currency)}
                </td>

                <td className={`num change ${trendClass(coin.price_change_percentage_24h_in_currency)}`}>
                  {formatPercent(coin.price_change_percentage_24h_in_currency)}
                </td>

                <td className={`num hide-sm change ${trendClass(coin.price_change_percentage_7d_in_currency)}`}>
                  {formatPercent(coin.price_change_percentage_7d_in_currency)}
                </td>

                <td className="num hide-md">{formatCompact(coin.market_cap, currency)}</td>
                <td className="num hide-md">{formatCompact(coin.total_volume, currency)}</td>

                <td className="hide-sm">
                  <Sparkline data={coin.sparkline_in_7d?.price} positive={sevenDayPositive} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function MarketSection({
  view,
  onView,
  watchCount,
  rows,
  loading,
  error,
  onRetry,
  sort,
  onSort,
  page,
  onPage,
  currency,
  watchlist,
  onToggleWatch,
  onSelect,
}) {
  return (
    <section className="card market-section">
      <div className="market-toolbar">
        <h2>Cryptocurrency prices</h2>
        <div className="tabs" role="tablist">
          <button
            className={`tab ${view === 'all' ? 'active' : ''}`}
            onClick={() => onView('all')}
            role="tab"
            aria-selected={view === 'all'}
          >
            All coins
          </button>
          <button
            className={`tab ${view === 'watchlist' ? 'active' : ''}`}
            onClick={() => onView('watchlist')}
            role="tab"
            aria-selected={view === 'watchlist'}
          >
            ★ Watchlist <span className="count">{watchCount}</span>
          </button>
        </div>
      </div>

      <MarketTable
        rows={rows}
        loading={loading}
        error={error}
        onRetry={onRetry}
        sort={sort}
        onSort={onSort}
        currency={currency}
        watchlist={watchlist}
        onToggleWatch={onToggleWatch}
        onSelect={onSelect}
        view={view}
      />

      {view === 'all' && !error && (
        <div className="pagination">
          <button className="btn ghost small" disabled={page === 1} onClick={() => onPage(page - 1)}>
            ← Previous
          </button>
          <span>
            Page {page} of {MAX_PAGES}
          </span>
          <button
            className="btn ghost small"
            disabled={page === MAX_PAGES}
            onClick={() => onPage(page + 1)}
          >
            Next →
          </button>
        </div>
      )}
    </section>
  )
}

/* =========================================================
   COIN DETAIL MODAL
   ========================================================= */

function CoinModal({ coinId, currency, onClose, isWatched, onToggleWatch }) {
  const [days, setDays] = useState(7)
  const { info, chart, loading, error } = useCoinDetail(coinId, currency, days)

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  const current = info?.id === coinId ? info : null
  const md = current?.market_data
  const price = md?.current_price?.[currency]
  const priceChangePositive = (chart?.prices?.at(-1)?.[1] ?? 0) >= (chart?.prices?.[0]?.[1] ?? 0)

  const detailItems = md
    ? [
        { label: 'Market Cap', value: formatCompact(md.market_cap?.[currency], currency) },
        { label: '24h Volume', value: formatCompact(md.total_volume?.[currency], currency) },
        {
          label: '24h Range',
          value: `${formatPrice(md.low_24h?.[currency], currency)} – ${formatPrice(md.high_24h?.[currency], currency)}`,
        },
        {
          label: 'All-Time High',
          value: formatPrice(md.ath?.[currency], currency),
          sub: `${formatPercent(md.ath_change_percentage?.[currency])} · ${formatDate(md.ath_date?.[currency])}`,
        },
        {
          label: 'All-Time Low',
          value: formatPrice(md.atl?.[currency], currency),
          sub: `${formatPercent(md.atl_change_percentage?.[currency])} · ${formatDate(md.atl_date?.[currency])}`,
        },
        {
          label: 'Fully Diluted Valuation',
          value: formatCompact(md.fully_diluted_valuation?.[currency], currency),
        },
        {
          label: 'Circulating Supply',
          value: `${formatNumber(md.circulating_supply)} ${current.symbol.toUpperCase()}`,
        },
        { label: 'Total Supply', value: formatNumber(md.total_supply) },
        { label: 'Max Supply', value: md.max_supply ? formatNumber(md.max_supply) : 'No cap' },
        { label: '7 Day Change', value: formatPercent(md.price_change_percentage_7d) },
        { label: '30 Day Change', value: formatPercent(md.price_change_percentage_30d) },
        { label: '1 Year Change', value: formatPercent(md.price_change_percentage_1y) },
      ]
    : []

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>

        {error && (
          <div className="state-card error">
            <p>⚠ {error}</p>
          </div>
        )}

        {!current && !error && <div className="modal-loading">Loading coin details…</div>}

        {current && (
          <>
            <header className="modal-header">
              <img src={current.image?.large} alt="" />
              <div>
                <h2>
                  {current.name} <span className="symbol">{current.symbol}</span>
                </h2>
                <span className="rank-badge">Rank #{current.market_cap_rank ?? '—'}</span>
              </div>
              <button
                className={`watch-btn ${isWatched ? 'active' : ''}`}
                onClick={() => onToggleWatch(current.id)}
              >
                {isWatched ? '★ Watching' : '☆ Add to watchlist'}
              </button>
            </header>

            <div className="modal-price">
              <span className="big-price">{formatPrice(price, currency)}</span>
              <span className={`change big ${trendClass(md?.price_change_percentage_24h)}`}>
                {formatPercent(md?.price_change_percentage_24h)} (24h)
              </span>
            </div>

            <div className="timeframes" role="group" aria-label="Chart timeframe">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.days}
                  className={days === tf.days ? 'active' : ''}
                  onClick={() => setDays(tf.days)}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            <div className="chart-box">
              {loading ? (
                <span className="chart-empty">Loading chart…</span>
              ) : (
                <PriceChart points={chart?.prices} positive={priceChangePositive} />
              )}
            </div>

            <div className="stats-detail">
              {detailItems.map((item) => (
                <div key={item.label} className="detail-item">
                  <span>{item.label}</span>
                  <strong>{item.value}</strong>
                  {item.sub && <small>{item.sub}</small>}
                </div>
              ))}
            </div>

            {current.description?.en && (
              <p className="description">
                {stripHtml(current.description.en).slice(0, 420)}
                {stripHtml(current.description.en).length > 420 && '…'}
                {current.links?.homepage?.[0] && (
                  <>
                    {' '}
                    <a href={current.links.homepage[0]} target="_blank" rel="noreferrer">
                      Official website ↗
                    </a>
                  </>
                )}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/* =========================================================
   CONVERTER INSIGHTS, FOOTER
   ========================================================= */

function Footer() {
  return (
    <footer className="footer">
      <div className="footer-inner">
        <span>© {new Date().getFullYear()} CoinPulse. Prices may be delayed and are not financial advice.Built by Adebara Mubaraq</span>
        <span>
          Market data by{' '}
          <a href="https://www.coingecko.com" target="_blank" rel="noreferrer">
            CoinGecko
          </a>
        </span>
      </div>
    </footer>
  )
}

/* =========================================================
   APP ROOT
   ========================================================= */

export default function App() {
  const [theme, setTheme] = useStoredState('coinpulse-theme', 'dark')
  const [currency, setCurrency] = useStoredState('coinpulse-currency', 'usd')
  const [watchlist, setWatchlist] = useStoredState('coinpulse-watchlist', ['bitcoin', 'ethereum'])

  const [view, setView] = useState('all')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState({ key: 'market_cap_rank', dir: 1 })
  const [selectedId, setSelectedId] = useState(null)
  const [query, setQuery] = useState('')
  const [tick, setTick] = useState(0)

  // Apply theme to <html>
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  // Auto-refresh market data
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), REFRESH_MS)
    return () => clearInterval(id)
  }, [])

  const refresh = useCallback(() => setTick((t) => t + 1), [])
  const closeModal = useCallback(() => setSelectedId(null), [])

  const market = useMarketList({ currency, page, ids: null, tick })
  const watchMarket = useMarketList({
    currency,
    page: 1,
    ids: view === 'watchlist' ? watchlist : [],
    tick,
  })
  const global = useGlobal(tick)
  const trending = useTrending(tick)
  const { results, searching } = useSearch(query)

  const activeData = view === 'watchlist' ? watchMarket.data : market.data

  const rows = useMemo(() => {
    const list = [...activeData]
    list.sort((a, b) => {
      const av = a[sort.key] ?? 0
      const bv = b[sort.key] ?? 0
      return (av - bv) * sort.dir
    })
    return list
  }, [activeData, sort])

  const handleSort = (key) => {
    setSort((prev) => ({
      key,
      dir: prev.key === key ? -prev.dir : key === 'market_cap_rank' ? 1 : -1,
    }))
  }

  const toggleWatch = useCallback((id) => {
    setWatchlist((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))
  }, [setWatchlist])

  return (
    <div className="app">
      <Header
        currency={currency}
        onCurrency={setCurrency}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        query={query}
        onQuery={setQuery}
        results={results}
        searching={searching}
        onSelect={setSelectedId}
      />

      <main className="container">
        {!API_KEY && (
          <div className="notice">
            No API key detected. Add <code>VITE_COINGECKO_API_KEY</code> to your <code>.env</code> file
            and restart the dev server for higher rate limits.
          </div>
        )}

        <Hero loading={market.loading} updatedAt={market.updatedAt} onRefresh={refresh} />

        <GlobalStats global={global} currency={currency} />

        <Trending items={trending} onSelect={setSelectedId} />

        <div className="grid-2">
          <Converter coins={market.data} currency={currency} />
          <Movers rows={market.data} currency={currency} onSelect={setSelectedId} />
        </div>

        <MarketSection
          view={view}
          onView={(v) => {
            setView(v)
            setSort({ key: 'market_cap_rank', dir: 1 })
          }}
          watchCount={watchlist.length}
          rows={rows}
          loading={view === 'watchlist' ? watchMarket.loading : market.loading}
          error={view === 'watchlist' ? watchMarket.error : market.error}
          onRetry={refresh}
          sort={sort}
          onSort={handleSort}
          page={page}
          onPage={setPage}
          currency={currency}
          watchlist={watchlist}
          onToggleWatch={toggleWatch}
          onSelect={setSelectedId}
        />
      </main>

      <Footer />

      {selectedId && (
        <CoinModal
          coinId={selectedId}
          currency={currency}
          onClose={closeModal}
          isWatched={watchlist.includes(selectedId)}
          onToggleWatch={toggleWatch}
        />
      )}
    </div>
  )
}