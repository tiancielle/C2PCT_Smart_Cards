'use client'

import { useState, useRef, useCallback } from 'react'
import { uploadAudio } from './api'

export function useAudioRecorder(sessionId: string | null) {
  const [isRecording, setIsRecording] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [recordingId, setRecordingId] = useState<string | null>(null)
  
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])

  const startRecording = useCallback(async () => {
    if (!sessionId) {
      setError('No session ID')
      return
    }
    setError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mediaRecorder = new MediaRecorder(stream)
      mediaRecorderRef.current = mediaRecorder
      chunksRef.current = []

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }

      mediaRecorder.onstop = async () => {
        setIsUploading(true)
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' })
        const file = new File([blob], `session_${sessionId}.webm`, { type: 'audio/webm' })
        
        try {
          const res = await uploadAudio(sessionId, file) as { recording_id: string };
          setRecordingId(res.recording_id)
        } catch (err) {
          console.error(err)
          setError('Failed to upload audio')
        } finally {
          setIsUploading(false)
        }
        
        // Cleanup stream
        stream.getTracks().forEach(track => track.stop())
      }

      mediaRecorder.start(1000) // Collect 1s chunks
      setIsRecording(true)
    } catch (err) {
      console.error(err)
      setError('Microphone access denied')
    }
  }, [sessionId])

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop()
      setIsRecording(false)
    }
  }, [isRecording])

  return {
    isRecording,
    isUploading,
    error,
    recordingId,
    startRecording,
    stopRecording
  }
}
