import { useState, useCallback, useRef } from 'react';

export type AgentRole = 'user' | 'assistant';
export type AgentType = 'facilitator' | 'coach' | 'creativity';

export interface ChatMessage {
  id: string;
  role: AgentRole;
  agentType?: AgentType;
  content: string;
  isStreaming?: boolean;
}

export function useAgentChat(sessionId: string) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const sendMessage = useCallback(async (payload: any) => {
    if (!sessionId) return;

    // Abort any ongoing stream
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();

    // Add user message to chat immediately if it's not a generic request
    const userText = payload.interaction?.user_answer || "Pouvez-vous m'aider avec ceci ?";
    const userMsgId = crypto.randomUUID();
    const assistantMsgId = crypto.randomUUID();

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: 'user', content: userText },
      { id: assistantMsgId, role: 'assistant', content: '', isStreaming: true, agentType: 'coach' }, // Default agent
    ]);

    setIsTyping(true);

    try {
      // Connect to the SSE stream using standard fetch
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'}/api/sessions/${sessionId}/coach/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: abortControllerRef.current.signal,
      });

      if (!response.ok) {
        throw new Error('Network response was not ok');
      }
      
      if (!response.body) {
        throw new Error('ReadableStream not supported in this browser.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let done = false;
      let assistantText = '';

      while (!done) {
        const { value, done: readerDone } = await reader.read();
        done = readerDone;
        
        if (value) {
          const chunkString = decoder.decode(value, { stream: true });
          
          // SSE formats data as "data: {json}\n\n"
          const lines = chunkString.split('\n');
          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const dataStr = line.replace('data: ', '').trim();
              if (dataStr === '[DONE]') {
                done = true;
                break;
              }
              
              if (dataStr) {
                try {
                  const data = JSON.parse(dataStr);
                  if (data.error) {
                    console.error('Agent error:', data.error);
                    assistantText = data.error;
                  } else {
                    assistantText += data.delta || '';
                    
                    // Dynamically update the last message
                    setMessages((prev) => {
                      const newMessages = [...prev];
                      const lastMsg = newMessages[newMessages.length - 1];
                      if (lastMsg.id === assistantMsgId) {
                        lastMsg.content = assistantText;
                        if (data.agent) {
                          lastMsg.agentType = data.agent as AgentType;
                        }
                      }
                      return newMessages;
                    });
                  }
                } catch (e) {
                  console.warn('Failed to parse SSE JSON chunk', e, dataStr);
                }
              }
            }
          }
        }
      }
      
      // Finalize the message
      setMessages((prev) => {
        const newMessages = [...prev];
        const lastMsg = newMessages[newMessages.length - 1];
        if (lastMsg.id === assistantMsgId) {
          lastMsg.isStreaming = false;
        }
        return newMessages;
      });

    } catch (error: any) {
      if (error.name !== 'AbortError') {
        console.error('Agent chat stream error:', error);
        setMessages((prev) => {
          const newMessages = [...prev];
          const lastMsg = newMessages[newMessages.length - 1];
          if (lastMsg.id === assistantMsgId) {
            lastMsg.content = '*(Erreur de connexion. Veuillez réessayer.)*';
            lastMsg.isStreaming = false;
          }
          return newMessages;
        });
      }
    } finally {
      setIsTyping(false);
      abortControllerRef.current = null;
    }
  }, [sessionId]);

  const clearMessages = useCallback(() => {
    setMessages([]);
  }, []);

  return {
    messages,
    isTyping,
    sendMessage,
    clearMessages,
  };
}
