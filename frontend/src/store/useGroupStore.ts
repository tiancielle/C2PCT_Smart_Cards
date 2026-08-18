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
  connect: (workshopId: string, token: string) => void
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
  
  connect: (workshopId: string, token: string) => {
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

    const ws = new WebSocket(`${wsBase}/api/ws/workshops/${workshopId}?token=${encodeURIComponent(token)}`)
    
    ws.onopen = () => {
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
    const { participants, chatMessages, clientId } = get()
    
    // Don't process our own broadcasted answer updates to prevent cursor jumping
    if (msg.action === 'update_answer' && msg.sender_id === clientId) {
      return
    }
    
    // Don't process our own justification updates
    if (msg.action === 'update_justification' && msg.sender_id === clientId) {
      return
    }

    switch (msg.action) {
      case 'user_joined':
        if (msg.client_id && !participants.includes(msg.client_id as string)) {
          set({ participants: [...participants, msg.client_id as string] })
        }
        break
        
      case 'user_left':
        set({ participants: participants.filter(id => id !== msg.client_id) })
        break
        
      case 'chat':
        set({ 
          chatMessages: [...chatMessages, {
            id: Math.random().toString(36).substring(7),
            sender_id: msg.sender_id || 'unknown',
            content: (msg.content as string) || '',
            timestamp: new Date().toISOString()
          }] 
        })
        break
        
      case 'update_answer':
        set({ sharedAnswer: msg.answer })
        break
        
      case 'draw_card':
        set({ participantsSubmitted: [] })
        // We can hook this into useSessionStore or trigger a global event
        // For simplicity, we just dispatch a custom event that the group page listens to
        window.dispatchEvent(new CustomEvent('group_draw_card', { detail: msg }))
        break
        
      case 'next_phase':
        set({ groupPhaseState: 'answering', groupJustificationText: '', groupVotes: {}, participantsSubmitted: [] })
        window.dispatchEvent(new CustomEvent('group_next_phase', { detail: msg }))
        break

      case 'request_state':
        window.dispatchEvent(new CustomEvent('group_request_state', { detail: msg }))
        break

      case 'send_state':
        window.dispatchEvent(new CustomEvent('group_send_state', { detail: msg }))
        break

      case 'report_progress':
        if (msg.clientId && typeof msg.progress === 'number') {
          get().setParticipantProgress(msg.clientId as string, msg.progress)
        }
        break
        
      case 'submit_answer':
        if (msg.sender_id && !get().participantsSubmitted.includes(msg.sender_id)) {
          set({ participantsSubmitted: [...get().participantsSubmitted, msg.sender_id] })
        }
        break

      // Justification & Voting
      case 'start_justification':
        set({ groupPhaseState: 'justifying', groupJustificationText: '', groupVotes: {} })
        break
        
      case 'update_justification':
        set({ groupJustificationText: msg.text })
        break
        
      case 'start_voting':
        set({ groupPhaseState: 'voting' })
        break
        
      case 'submit_vote':
        if (msg.sender_id && msg.vote) {
          set(state => ({
            groupVotes: { ...state.groupVotes, [msg.sender_id as string]: msg.vote as 'accept' | 'reject' }
          }))
        }
        break
        
      case 'reject_justification':
        set({ groupPhaseState: 'justifying', groupVotes: {} })
        break
    }
  }
}))
