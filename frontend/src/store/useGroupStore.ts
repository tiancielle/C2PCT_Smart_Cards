'use client'

import { create } from 'zustand'
import { wsBaseUrl } from '@/lib/config'
import { ReconnectingSocket, TypingBatcher, type ConnectionStatus, type SocketLike } from '@/lib/groupSocket'

export interface ChatMessage {
  id: string
  sender_id: string
  content: string
  timestamp: string
}

interface GroupState {
  // Connection
  socket: ReconnectingSocket | null
  isConnected: boolean                 // true once the server snapshot arrived
  connectionStatus: ConnectionStatus   // 'reconnecting' → show the "reconnecting…" banner
  groupId: string | null
  clientId: string | null

  // State
  participants: string[]
  participantsSubmitted: string[]
  chatMessages: ChatMessage[]
  sharedAnswer: string

  // Voting & Justification State
  groupPhaseState: 'answering' | 'justifying' | 'voting'
  groupJustificationText: string
  groupVotes: Record<string, 'accept' | 'reject'>

  // Facilitator messages, "<phase>:<locale>" → text (null = generation failed)
  facilitatorMessages: Record<string, string | null>

  // Participant progress
  participantsProgress: Record<string, number>

  // Actions
  connect: (workshopId: string, sessionId: string, token: string) => void
  disconnect: () => void
  sendMessage: (action: string, payload?: Record<string, unknown>) => void

  // Handlers for incoming messages
  _handleMessage: (msg: { action: string; [key: string]: unknown }) => void

  // Updaters (for local UI binding)
  setSharedAnswer: (answer: string) => void
  setGroupPhaseState: (state: 'answering' | 'justifying' | 'voting') => void
  setGroupJustificationText: (text: string) => void
  setGroupVotes: (votes: Record<string, 'accept' | 'reject'>) => void
  setParticipantProgress: (clientId: string, progress: number) => void

  // Handler for progress updates
  reportProgress: (clientId: string, progress: number) => void
}

/** Shape of the server-held session state (backend/app/core/group_state.py). */
export interface ServerState {
  current_phase: string
  phase_card_indices: Record<string, number>
  stage: 'answering' | 'justifying' | 'voting'
  submitted: string[]
  shared_answer: string
  justification: string
  voters: string[]
  votes: Record<string, 'accept' | 'reject'>
  online: string[]
  completed: boolean
  facilitator?: Record<string, string>
}

// Keystrokes (shared answer, justification) are batched: the latest text goes out
// about every 300 ms. If the connection is down, it is kept and sent after the reconnect.
const typing = new TypingBatcher((action, payload) => {
  const socket = useGroupStore.getState().socket
  return socket ? socket.send(JSON.stringify({ action, ...payload })) : false
})

let removeOnlineListener: (() => void) | null = null

function clientIdFromToken(token: string): string {
  try {
    return JSON.parse(atob(token.split('.')[1])).sub
  } catch {
    return 'unknown'
  }
}

export const useGroupStore = create<GroupState>((set, get) => ({
  socket: null,
  isConnected: false,
  connectionStatus: 'idle',
  groupId: null,
  clientId: null,

  participants: [],
  participantsSubmitted: [],
  chatMessages: [],
  sharedAnswer: '',
  groupPhaseState: 'answering',
  groupJustificationText: '',
  groupVotes: {},
  facilitatorMessages: {},
  participantsProgress: {},

  connect: (workshopId: string, sessionId: string, token: string) => {
    get().socket?.stop()
    removeOnlineListener?.()

    const socket = new ReconnectingSocket({
      // NEXT_PUBLIC_WS_URL, else derived from the API URL, else same host (production behind Caddy)
      url: `${wsBaseUrl()}/api/ws/workshops/${workshopId}?session_id=${sessionId}`,
      // The browser WebSocket has the members SocketLike uses (its handlers take DOM event types)
      createSocket: (url) => new WebSocket(url) as unknown as SocketLike,
      // The token goes in the first message, not the URL (URLs end up in server logs)
      onOpen: (ws) => ws.send(JSON.stringify({ action: 'auth', token })),
      onMessage: (data) => {
        try {
          get()._handleMessage(JSON.parse(data))
        } catch (err) {
          console.error('Failed to parse WS message', err)
        }
      },
      onStatus: (status) => {
        if (get().socket !== socket) return // replaced by a newer connect()
        set({ connectionStatus: status, isConnected: status === 'connected' })
      },
    })
    set({ socket, groupId: workshopId, clientId: clientIdFromToken(token) })

    // Back online after a network loss: reconnect now instead of waiting for the backoff
    const onOnline = () => socket.retryNow()
    window.addEventListener('online', onOnline)
    removeOnlineListener = () => window.removeEventListener('online', onOnline)

    socket.start()
  },

  disconnect: () => {
    typing.flush() // last keystrokes before leaving
    typing.clear()
    get().socket?.stop()
    removeOnlineListener?.()
    removeOnlineListener = null
    set({
      socket: null,
      isConnected: false,
      connectionStatus: 'idle',
      groupId: null,
      participants: [],
      participantsSubmitted: [],
      chatMessages: [],
      sharedAnswer: '',
      groupPhaseState: 'answering',
      groupJustificationText: '',
      groupVotes: {},
      facilitatorMessages: {},
    })
  },

  sendMessage: (action: string, payload: Record<string, unknown> = {}) => {
    typing.flush() // pending text first, so e.g. the justification arrives before start_voting
    get().socket?.send(JSON.stringify({ action, ...payload }))
  },

  setSharedAnswer: (answer: string) => {
    set({ sharedAnswer: answer })
    typing.queue('update_answer', { answer })
  },

  setGroupPhaseState: (state) => set({ groupPhaseState: state }),

  setGroupJustificationText: (text) => {
    set({ groupJustificationText: text })
    typing.queue('update_justification', { text })
  },

  setGroupVotes: (votes) => set({ groupVotes: votes }),
  setParticipantProgress: (clientId, progress) => {
    set(state => ({
      participantsProgress: { ...state.participantsProgress, [clientId]: progress }
    }))
  },
  reportProgress: (clientId, progress) => {
    get().sendMessage('report_progress', { clientId, progress })
  },

  _handleMessage: (msg: { action: string; sender_id?: string; answer?: string; text?: string; [key: string]: unknown }) => {
    const { chatMessages, clientId } = get()

    // Don't process our own broadcasted answer updates to prevent cursor jumping
    if (msg.action === 'update_answer' && msg.sender_id === clientId) {
      return
    }

    // Don't process our own justification updates
    if (msg.action === 'update_justification' && msg.sender_id === clientId) {
      return
    }

    // The server owns the session state; 'state' is broadcast after every structural change
    const applyState = (state: ServerState) => {
      set(s => ({
        participants: state.online,
        participantsSubmitted: state.submitted,
        groupPhaseState: state.stage,
        groupVotes: state.votes,
        facilitatorMessages: { ...s.facilitatorMessages, ...(state.facilitator ?? {}) },
      }))
      window.dispatchEvent(new CustomEvent('group_state', { detail: state }))
    }

    switch (msg.action) {
      case 'snapshot': {
        // On join and after every reconnect: full state plus chat history. Text typed while
        // the connection was down wins over the server's copy and is sent right after.
        const state = msg.state as ServerState
        set(s => ({
          chatMessages: (msg.chat as ChatMessage[]) ?? [],
          sharedAnswer: typing.has('update_answer') ? s.sharedAnswer : state.shared_answer,
          groupJustificationText: typing.has('update_justification') ? s.groupJustificationText : state.justification,
        }))
        applyState(state)
        get().socket?.markReady()
        typing.flush()
        break
      }

      case 'state':
        applyState(msg.state as ServerState)
        break

      case 'chat':
        set({
          chatMessages: [...chatMessages, {
            id: (msg.id as string) || Math.random().toString(36).substring(7),
            sender_id: msg.sender_id || 'unknown',
            content: (msg.content as string) || '',
            timestamp: (msg.timestamp as string) || new Date().toISOString()
          }]
        })
        break

      case 'update_answer':
        set({ sharedAnswer: msg.answer })
        break

      case 'draw_card':
        set({ sharedAnswer: '' })
        window.dispatchEvent(new CustomEvent('group_draw_card', { detail: msg }))
        break

      case 'next_phase':
        set({ sharedAnswer: '', groupJustificationText: '' })
        window.dispatchEvent(new CustomEvent('group_next_phase', { detail: msg }))
        break

      case 'report_progress':
        if (msg.clientId && typeof msg.progress === 'number') {
          get().setParticipantProgress(msg.clientId as string, msg.progress)
        }
        break

      case 'update_justification':
        set({ groupJustificationText: msg.text })
        break

      case 'reject_justification':
        window.dispatchEvent(new CustomEvent('group_vote_rejected'))
        break

      case 'facilitator':
        // One message per group and phase, generated once on the server and broadcast to all
        set(s => ({
          facilitatorMessages: {
            ...s.facilitatorMessages,
            [`${msg.phase as string}:${msg.locale as string}`]: (msg.message as string | null) ?? null,
          },
        }))
        break
    }
  }
}))
