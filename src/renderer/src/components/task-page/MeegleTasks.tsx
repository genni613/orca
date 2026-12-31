import { useMeegleAgents } from './use-meegle-agents'
import { MyDefects } from './MeegleDefects'
import { useMeegleSection } from './use-meegle-section'
import { Checklists } from './MeegleTesting'
import { GroupActivityList } from './MeegleGroup'
import { useAssistant } from '../use-feishu-assistant'
import { meegleReads } from '../meegle-reads'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { RefreshCw, ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { runMeegle } from '../use-meegle-connection'
import type { Board, Detail, Prds, Result, MeegleApi } from '../../../../shared/meegle'
import { MeegleBoard } from './MeegleBoard'
import { Requirement } from './MeegleRequirement'
export function MeegleTasks({
  account,
  api,
  space,
  picker
}: {
  account: string
  api: MeegleApi
  space: string
  picker: React.ReactNode
}) {
  const [board, setBoard] = useState<Board | undefined>(() => meegleReads.snapshot(account, space))
  const homeVisible = useRef(true)
  const [item, setItem] = useState<Detail>()
  const [docs, setDocs] = useState<Prds>()
  const [selected, setSelected] = useState('')
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const generation = useRef(0)
  function clearDetail() {
    setSelected('')
    setItem(undefined)
    setDocs(undefined)
  }
  useEffect(
    () =>
      meegleReads.subscribe(
        account,
        space,
        (value) => {
          if (homeVisible.current) {
            setBoard(value)
          }
        },
        (message, reset) => {
          if (!homeVisible.current) {
            return
          }
          // Selecting a preview starts a separate request; revocation must still clear it.
          if (reset) {
            generation.current++
            setBusy('')
            clearDetail()
            setBoard(undefined)
            setQuery('')
            meegleReads.clear()
            void runMeegle()
          } else {
            setBoard((old) =>
              old?.partial
                ? { ...old, partial: false, warning: '仅获取到部分数据，请刷新重试。' }
                : old
            )
          }
          setError(message)
        }
      ),
    [account, space]
  )
  async function request<T>(
    load: () => Promise<Result<T>>,
    label: string,
    success: (value: T) => void
  ) {
    const token = ++generation.current
    setBusy(label)
    setError('')
    try {
      const result = await load()
      if (token !== generation.current) {
        return
      }
      if ('error' in result) {
        if (result.reset) {
          meegleReads.clear()
          void runMeegle()
          clearDetail()
          setBoard(undefined)
          setQuery('')
        }
        setError(result.error)
      } else {
        success(result.value)
      }
    } catch {
      if (token === generation.current) {
        setError('连接失败，请重试。')
      }
    } finally {
      if (token === generation.current) {
        setBusy('')
      }
    }
  }
  function refresh(key?: string, search = '', initial = false) {
    if (!initial) {
      meegleReads.clear()
    }
    clearDetail()
    homeVisible.current = !search
    if (search || searching) {
      setBoard(undefined)
    }
    setQuery(search)
    setSearching(!!search.trim())
    const load = () => api.board(key ?? space, search)
    void request(
      search ? load : () => meegleReads.home(account, space, api, !initial),
      '正在读取我的需求与排期…',
      setBoard
    )
  }
  const jump = useAssistant((s) => s.jump)
  const openAlert = (id: string) => {
    if (board?.items.some((i) => i.id === id)) {
      select(id)
      return
    }
    clearDetail()
    homeVisible.current = false
    meegleReads.clear()
    setSearching(true)
    setQuery(id)
    void request(
      () => api.board(space, id),
      '正在定位需求…',
      (next) => {
        setBoard(next)
        if (next.items.some((i) => i.id === id)) {
          select(id, next)
        } else {
          setError('当前账号无法查看此需求。')
        }
      }
    )
  }
  const started = useRef(false)
  const initialLoad = useEffectEvent(() => {
    if (started.current && !jump) {
      return
    }
    started.current = true
    if (jump?.account === account && jump.space === space) {
      useAssistant.setState({ jump: undefined })
      openAlert(jump.id)
    } else if (!board || board.partial) {
      refresh(space, '', true)
    }
  })
  useEffect(() => {
    const timer = setTimeout(() => initialLoad(), 0)
    return () => {
      clearTimeout(timer)
    }
  }, [jump])
  useEffect(
    () => () => {
      generation.current = -1
    },
    []
  )
  function select(id: string, current = board) {
    if (!current) {
      return
    }
    clearDetail()
    setSelected(id)
    const documents = meegleReads
      .docs(current.scope, id, () => api.documents(current.scope, id))
      .catch((): Result<Prds> => ({ error: '文档读取失败，请重试。', reset: false }))
    void request(
      () => meegleReads.detail(current.scope, id, () => api.detail(current.scope, id)),
      '正在读取需求…',
      (value) => {
        setItem(value)
        void request(
          () => documents,
          '正在读取 PRD…',
          (result) => {
            setDocs(result)
            const first = result.docs[0]
            if (first) {
              setBoard(
                (previous) =>
                  previous && {
                    ...previous,
                    items: previous.items.map((row) =>
                      row.id === id
                        ? {
                            ...row,
                            prdTitle: first.title,
                            prdKeys: result.docs.map((doc) => doc.key)
                          }
                        : row
                    )
                  }
              )
            }
          }
        )
      }
    )
  }
  const scope = board?.partial ? undefined : board?.scope
  const agents = useMeegleAgents(account, space, board, api)
  const checks = useMeegleSection(scope, api.checklists)
  const assigned = useMeegleSection(scope, api.assignedDefects)
  const defects = useMeegleSection(scope, api.linkedDefects, 120000, board?.items.length)
  const preview = board?.items.find((i) => i.id === selected)
  return (
    <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {picker}
        {board?.current && (
          <form
            className="flex min-w-0 flex-1 gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              refresh(board.current?.key, query)
            }}
          >
            <Input
              maxLength={100}
              placeholder="按名称或编号查找我的需求"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Button size="sm" variant="outline" type="submit">
              搜索
            </Button>
          </form>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={!!busy && !board}
          onClick={() => refresh(board?.current?.key, searching ? query : '')}
        >
          <RefreshCw />
          刷新
        </Button>
      </div>
      <GroupActivityList account={account} space={space} onSelect={openAlert} />
      {!selected && !searching && board?.current && !board.partial && (
        <div className="space-y-2">
          <MyDefects assigned={assigned} onSelect={openAlert} />
          <details className="text-xs">
            <summary className="cursor-pointer">
              我的提测清单 · {checks.error ? '读取异常' : (checks.data?.length ?? '读取中')}
            </summary>
            <div className="max-h-52 scrollbar-sleek overflow-y-auto py-2">
              <Checklists checks={checks} />
            </div>
          </details>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {board?.partial && (
        <p role="status" className="text-xs text-muted-foreground">
          {board.week ? '已显示个人排期，正在补充需求列表…' : '正在补充个人排期…'}
        </p>
      )}
      {board?.warning && <p className="text-xs text-muted-foreground">{board.warning}</p>}
      {busy && !board?.partial && (
        <p role="status" className="text-xs text-muted-foreground">
          {busy}
        </p>
      )}
      {board && !board.current && (
        <p className="text-sm">
          {board.spaces.length ? '请选择飞书项目空间' : '当前账号没有可用空间'}
        </p>
      )}
      {board?.current && (
        <div
          className={
            selected
              ? 'grid min-h-0 flex-1 grid-cols-[minmax(14rem,30%)_1fr] gap-4'
              : 'flex min-h-0 flex-1'
          }
        >
          <MeegleBoard
            agents={agents}
            defects={defects}
            checks={checks}
            key={board.partial ? 'partial' : 'full'}
            board={board}
            searching={searching}
            selected={selected}
            select={select}
            busy={busy}
            more={
              board.more && (
                <Button
                  size="sm"
                  disabled={!!busy}
                  variant="ghost"
                  onClick={() =>
                    void request(
                      () => {
                        meegleReads.clear()
                        return api.more(board.scope)
                      },
                      '正在读取下一页…',
                      (result) =>
                        setBoard({ ...board, ...result, items: [...board.items, ...result.items] })
                    )
                  }
                >
                  加载更多
                </Button>
              )
            }
          />
          {selected && (
            <div key={selected} className="min-w-0 scrollbar-sleek overflow-y-auto px-2 pb-6">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  generation.current++
                  clearDetail()
                  setBusy('')
                  setError('')
                }}
              >
                <ArrowLeft />
                返回看板
              </Button>
              {item ? (
                <Requirement
                  progress={agents.get(selected)}
                  defects={defects}
                  checks={checks}
                  account={account}
                  space={space}
                  item={item}
                  board={board}
                  docs={docs}
                />
              ) : preview ? (
                <div className="space-y-2">
                  <h3 className="font-semibold">{preview.title}</h3>
                  <p className="text-sm text-muted-foreground">
                    #{preview.id} · {preview.status}
                  </p>
                </div>
              ) : null}
              {selected && error && (
                <Button variant="outline" size="sm" onClick={() => select(selected)}>
                  重试详情
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
