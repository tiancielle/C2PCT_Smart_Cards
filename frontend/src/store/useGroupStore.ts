'use client'

import { create } from 'zustand'

export interface ChatMessage {
  id: string
  sender_id: string
  content: string
  timestamp: string
}

interface GroupState {
  // Connection
  socket: WebSocket | null
  isConnected: boolean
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
  
  // Participant progress (New)
  participantsProgress: Record<string, number> // Map of clientId to currentCardIndex or similar
  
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
}

export const useGroupStore = create<GroupState>((set, get) => ({
  socket: null,
  isConnected: false,
  groupId: null,
  clientId: null,
  
  participants: [],
  participantsSubmitted: [],
  chatMessages: [],
  sharedAnswer: '',
  groupPhaseState: 'answering',
  groupJustificationText: '',
  groupVotes: {},
  participantsProgress: {},
  
  connect: (workshopId: string, sessionId: string, token: string) => {
    // Prevent multiple connections
    if (get().socket) {
      get().socket?.close()
    }

    // Derive WebSocket base URL:
    // 1. Use NEXT_PUBLIC_WS_URL if explicitly set (recommended for production)
    // 2. Derive from NEXT_PUBLIC_API_URL by swapping http→ws (convenient for staging)
    // 3. Fall back to ws://localhost:8000 for local dev
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? ''
    const wsBase =
      process.env.NEXT_PUBLIC_WS_URL ||
      (apiUrl ? apiUrl.replace(/^https?/, (p) => (p === 'https' ? 'wss' : 'ws')) : 'ws://localhost:8000')

    // The token goes in the first message, not the URL (URLs end up in server logs)
    const ws = new WebSocket(`${wsBase}/api/ws/workshops/${workshopId}?session_id=${sessionId}`)
    
    ws.onopen = () => {
      ws.send(JSON.stringify({ action: 'auth', token }))
      // Decode JWT to get clientId for UI matching
      let clientId = 'unknown'
      try {
        const payload = JSON.parse(atob(token.split('.')[1]))
        clientId = payload.sub
      } catch {
        // ignore
      }
      
      set({ socket: ws, isConnected: true, groupId: workshopId, clientId })
    }
    
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data)
        get()._handleMessage(data)
      } catch (err) {
        console.error("Failed to parse WS message", err)
      }
    }
    
    ws.onclose = () => {
      set({ socket: null, isConnected: false })
    }
  },
  
  disconnect: () => {
    const { socket } = get()
    if (socket) {
      socket.close()
    }
    set({ 
      socket: null, 
      isConnected: false, 
      groupId: null, 
      participants: [], 
      participantsSubmitted: [],
      chatMessages: [], 
      sharedAnswer: '',
      groupPhaseState: 'answering',
      groupJustificationText: '',
      groupVotes: {}
    })
  },
  
  sendMessage: (action: string, payload: Record<string, unknown> = {}) => {
    const { socket, isConnected } = get()
    if (socket && isConnected) {
      socket.send(JSON.stringify({ action, ...payload }))
    }
  },
  
  setSharedAnswer: (answer: string) => {
    set({ sharedAnswer: answer })
    // Broadcast the change (debounced slightly to avoid spam, or just sent raw)
    // To keep it simple, we send the raw keystrokes over WS.
    get().sendMessage('update_answer', { answer })
  },

  setGroupPhaseState: (state) => set({ groupPhaseState: state }),
  
  setGroupJustificationText: (text) => {
    set({ groupJustificationText: text })
    get().sendMessage('update_justification', { text })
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
      set({
        participants: state.online,
        participantsSubmitted: state.submitted,
        groupPhaseState: state.stage,
        groupVotes: state.votes,
      })
      window.dispatchEvent(new CustomEvent('group_state', { detail: state }))
    }

    switch (msg.action) {
      case 'snapshot': {
        // On (re)join: full state plus chat history, so late joiners catch up
        const state = msg.state as ServerState
        set({
          chatMessages: (msg.chat as ChatMessage[]) ?? [],
          sharedAnswer: state.shared_answer,
          groupJustificationText: state.justification,
        })
        applyState(state)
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
    }
  }
}))
