'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { callAIAgent } from '@/lib/aiAgent'
import { uploadAndTrainDocument, getDocuments, deleteDocuments, validateFile } from '@/lib/ragKnowledgeBase'
import type { RAGDocument } from '@/lib/ragKnowledgeBase'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'
import { FiSend, FiUpload, FiFile, FiTrash2, FiX, FiChevronDown, FiChevronUp, FiPackage, FiCheck, FiAlertCircle, FiBookOpen, FiMessageSquare } from 'react-icons/fi'

// Constants
const AGENT_ID = '6998392d07f346cb61eddc61'
const RAG_ID = '69983917e12ce168202e73d8'

const SUGGESTED_PROMPTS = [
  'I need help choosing a product',
  'Compare options for my use case',
  "What's best for small teams?",
  'Tell me about your top products',
]

const SAMPLE_MESSAGES: ChatMessage[] = [
  {
    id: 'sample-1',
    role: 'user',
    content: 'I need a lightweight laptop with long battery life for remote work.',
  },
  {
    id: 'sample-2',
    role: 'agent',
    content: 'Based on your needs for a lightweight laptop with long battery life, here are my top recommendations.',
    products: [
      {
        name: 'UltraBook Pro X1',
        features: ['1.1 kg ultralight design', '14-hour battery life', 'Intel Core i7 processor', 'Thunderbolt 4 ports'],
        fit_reasoning: 'This product perfectly matches your need for portability and extended battery life, making it ideal for remote work from anywhere.',
      },
      {
        name: 'AirSlim Creator 15',
        features: ['1.3 kg carbon fiber body', '12-hour battery', 'RTX 4060 GPU', '15.6" OLED display'],
        fit_reasoning: 'Slightly heavier but offers a larger display and dedicated GPU, great if your remote work involves creative tasks.',
      },
      {
        name: 'WorkStation Flex S',
        features: ['1.2 kg magnesium chassis', '16-hour battery', 'Ryzen 7 Pro', 'MIL-STD durability'],
        fit_reasoning: 'Best-in-class battery life with enterprise-grade durability, perfect for professionals who travel frequently.',
      },
    ],
  },
]

// Types
interface Product {
  name: string
  features: string[]
  fit_reasoning: string
}

interface ChatMessage {
  id: string
  role: 'user' | 'agent'
  content: string
  products?: Product[]
  isError?: boolean
}

interface ParsedAgentResponse {
  response: string
  products: Product[]
}

// Markdown renderer
function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-1.5">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### '))
          return <h4 key={i} className="font-semibold text-sm mt-3 mb-1">{line.slice(4)}</h4>
        if (line.startsWith('## '))
          return <h3 key={i} className="font-semibold text-base mt-3 mb-1">{line.slice(3)}</h3>
        if (line.startsWith('# '))
          return <h2 key={i} className="font-bold text-lg mt-4 mb-2">{line.slice(2)}</h2>
        if (line.startsWith('- ') || line.startsWith('* '))
          return <li key={i} className="ml-4 list-disc text-sm">{formatInline(line.slice(2))}</li>
        if (/^\d+\.\s/.test(line))
          return <li key={i} className="ml-4 list-decimal text-sm">{formatInline(line.replace(/^\d+\.\s/, ''))}</li>
        if (!line.trim()) return <div key={i} className="h-1" />
        return <p key={i} className="text-sm leading-relaxed">{formatInline(line)}</p>
      })}
    </div>
  )
}

function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? <strong key={i} className="font-semibold">{part}</strong> : part
  )
}

// Parse agent response robustly
function parseAgentResponse(result: any): ParsedAgentResponse {
  try {
    // Try result.response.result first (most common path for JSON agents)
    let data = result?.response?.result
    if (data) {
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data)
        } catch {
          return { response: data, products: [] }
        }
      }
      if (typeof data === 'object' && data !== null) {
        const responseText = data?.response ?? data?.text ?? data?.message ?? ''
        const products = Array.isArray(data?.products) ? data.products : []
        if (responseText || products.length > 0) {
          return { response: String(responseText), products }
        }
      }
    }

    // Try result.response directly
    let rawResponse = result?.response
    if (typeof rawResponse === 'string') {
      try {
        rawResponse = JSON.parse(rawResponse)
      } catch {
        return { response: rawResponse, products: [] }
      }
    }
    if (typeof rawResponse === 'object' && rawResponse !== null) {
      // Check for nested .result
      if (rawResponse?.result && typeof rawResponse.result === 'object') {
        const nested = rawResponse.result
        const responseText = nested?.response ?? nested?.text ?? nested?.message ?? ''
        const products = Array.isArray(nested?.products) ? nested.products : []
        if (responseText || products.length > 0) {
          return { response: String(responseText), products }
        }
      }
      // Direct fields on response
      const responseText = rawResponse?.response ?? rawResponse?.message ?? rawResponse?.text ?? ''
      const products = Array.isArray(rawResponse?.products) ? rawResponse.products : []
      return { response: String(responseText), products }
    }

    return { response: String(result?.response ?? 'I received your message but could not parse the response.'), products: [] }
  } catch {
    return { response: 'An unexpected error occurred while parsing the response.', products: [] }
  }
}

// Product Card component
function ProductCard({ product, index }: { product: Product; index: number }) {
  const features = Array.isArray(product?.features) ? product.features : []
  return (
    <Card className="mt-3 bg-secondary/50 border-primary/20 shadow-md hover:shadow-lg transition-all duration-300">
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
            <FiPackage className="w-4 h-4 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="font-semibold font-serif text-base text-foreground tracking-wide">{product?.name ?? 'Unnamed Product'}</h4>
            {features.length > 0 && (
              <ul className="mt-2 space-y-1">
                {features.slice(0, 4).map((feature, fi) => (
                  <li key={fi} className="flex items-start gap-2 text-sm text-muted-foreground">
                    <FiCheck className="w-3.5 h-3.5 text-accent mt-0.5 flex-shrink-0" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
            )}
            {product?.fit_reasoning && (
              <div className="mt-2.5 p-2.5 bg-primary/5 rounded-md border border-primary/10">
                <p className="text-xs text-muted-foreground italic leading-relaxed">
                  {product.fit_reasoning}
                </p>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// Typing indicator component
function TypingIndicator() {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
        <FiPackage className="w-4 h-4 text-primary" />
      </div>
      <div className="flex items-center gap-1.5 bg-card px-4 py-3 rounded-2xl rounded-bl-sm shadow-sm border border-border/30">
        <span className="w-2 h-2 bg-muted-foreground/40 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
        <span className="w-2 h-2 bg-muted-foreground/40 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
        <span className="w-2 h-2 bg-muted-foreground/40 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
      </div>
    </div>
  )
}

// Chat message bubble
function MessageBubble({ message }: { message: ChatMessage }) {
  const isUser = message.role === 'user'
  const products = Array.isArray(message?.products) ? message.products : []

  return (
    <div className={`flex w-full ${isUser ? 'justify-end' : 'justify-start'} mb-4`}>
      <div className={`flex items-start gap-3 max-w-[85%] ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
        {!isUser && (
          <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0 mt-0.5">
            <FiPackage className="w-4 h-4 text-primary" />
          </div>
        )}
        <div className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
          <div
            className={`px-4 py-3 rounded-2xl text-sm leading-relaxed ${
              isUser
                ? 'bg-primary text-primary-foreground rounded-br-sm shadow-md'
                : message.isError
                  ? 'bg-destructive/10 text-destructive border border-destructive/20 rounded-bl-sm'
                  : 'bg-card text-card-foreground rounded-bl-sm shadow-sm border border-border/30'
            }`}
          >
            {message.isError ? (
              <div className="flex items-center gap-2">
                <FiAlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{message.content}</span>
              </div>
            ) : (
              renderMarkdown(message.content)
            )}
          </div>
          {products.length > 0 && (
            <div className="w-full mt-1 space-y-0">
              {products.map((product, idx) => (
                <ProductCard key={idx} product={product} index={idx} />
              ))}
            </div>
          )}
        </div>
        {isUser && (
          <div className="w-8 h-8 rounded-full bg-accent/20 flex items-center justify-center flex-shrink-0 mt-0.5">
            <FiMessageSquare className="w-4 h-4 text-accent" />
          </div>
        )}
      </div>
    </div>
  )
}

// Knowledge Base Upload Panel
function KnowledgeBasePanel({
  isOpen,
  onClose,
}: {
  isOpen: boolean
  onClose: () => void
}) {
  const [documents, setDocuments] = useState<RAGDocument[]>([])
  const [uploading, setUploading] = useState(false)
  const [loadingDocs, setLoadingDocs] = useState(false)
  const [uploadStatus, setUploadStatus] = useState<string | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const fetchDocs = useCallback(async () => {
    setLoadingDocs(true)
    try {
      const res = await getDocuments(RAG_ID)
      if (res.success && Array.isArray(res?.documents)) {
        setDocuments(res.documents)
      }
    } catch {
      // silently fail
    }
    setLoadingDocs(false)
  }, [])

  useEffect(() => {
    if (isOpen) {
      fetchDocs()
    }
  }, [isOpen, fetchDocs])

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return

    const file = files[0]
    const validation = validateFile(file)
    if (!validation.valid) {
      setUploadError(validation.error ?? 'Unsupported file type')
      return
    }

    setUploading(true)
    setUploadStatus(null)
    setUploadError(null)

    try {
      const res = await uploadAndTrainDocument(RAG_ID, file)
      if (res.success) {
        setUploadStatus(`"${file.name}" uploaded and trained successfully.`)
        await fetchDocs()
      } else {
        setUploadError(res?.error ?? 'Failed to upload document.')
      }
    } catch {
      setUploadError('An error occurred during upload.')
    }
    setUploading(false)

    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleDelete = async (docName: string) => {
    try {
      const res = await deleteDocuments(RAG_ID, [docName])
      if (res.success) {
        setDocuments((prev) => prev.filter((d) => d.fileName !== docName))
      }
    } catch {
      // silently fail
    }
  }

  if (!isOpen) return null

  return (
    <div className="absolute top-0 right-0 w-80 h-full bg-card border-l border-border/50 shadow-xl z-20 flex flex-col">
      <div className="flex items-center justify-between p-4 border-b border-border/30">
        <div className="flex items-center gap-2">
          <FiBookOpen className="w-4 h-4 text-primary" />
          <h3 className="font-serif font-semibold text-sm">Knowledge Base</h3>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose} className="h-7 w-7 p-0">
          <FiX className="w-4 h-4" />
        </Button>
      </div>

      <div className="p-4 border-b border-border/30">
        <p className="text-xs text-muted-foreground mb-3">
          Upload product documentation (PDF, DOCX, TXT) to enhance recommendations.
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.txt"
          onChange={handleFileUpload}
          className="hidden"
          id="kb-file-upload"
        />
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
        >
          {uploading ? (
            <span className="flex items-center gap-2">
              <span className="w-3.5 h-3.5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              Uploading...
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <FiUpload className="w-3.5 h-3.5" />
              Upload Document
            </span>
          )}
        </Button>
        {uploadStatus && (
          <p className="mt-2 text-xs text-green-700 bg-green-50 p-2 rounded-md border border-green-200">{uploadStatus}</p>
        )}
        {uploadError && (
          <p className="mt-2 text-xs text-destructive bg-destructive/10 p-2 rounded-md border border-destructive/20">{uploadError}</p>
        )}
      </div>

      <ScrollArea className="flex-1 p-4">
        <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">Documents</h4>
        {loadingDocs ? (
          <div className="space-y-2">
            {[1, 2, 3].map((k) => (
              <div key={k} className="animate-pulse bg-muted rounded-lg h-10 w-full" />
            ))}
          </div>
        ) : documents.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-6">No documents uploaded yet.</p>
        ) : (
          <div className="space-y-2">
            {documents.map((doc, idx) => (
              <div key={idx} className="flex items-center gap-2 p-2 rounded-md bg-secondary/30 border border-border/20">
                <FiFile className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                <span className="text-xs text-foreground truncate flex-1">{doc?.fileName ?? 'Unknown'}</span>
                {doc?.status && (
                  <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                    {doc.status}
                  </Badge>
                )}
                <button
                  onClick={() => handleDelete(doc?.fileName ?? '')}
                  className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                >
                  <FiTrash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </ScrollArea>
    </div>
  )
}

// ErrorBoundary
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, error: '' }
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
          <div className="text-center p-8 max-w-md">
            <h2 className="text-xl font-semibold mb-2">Something went wrong</h2>
            <p className="text-muted-foreground mb-4 text-sm">{this.state.error}</p>
            <button
              onClick={() => this.setState({ hasError: false, error: '' })}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm"
            >
              Try again
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// Main Page
export default function Page() {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [inputValue, setInputValue] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [sessionId, setSessionId] = useState('')
  const [showSampleData, setShowSampleData] = useState(false)
  const [kbOpen, setKbOpen] = useState(false)
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)
  const [agentInfoExpanded, setAgentInfoExpanded] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Generate session ID once on mount
  useEffect(() => {
    const id = 'session-' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15)
    setSessionId(id)
  }, [])

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, isLoading])

  // Auto-resize textarea
  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputValue(e.target.value)
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 120) + 'px'
    }
  }

  const sendMessage = useCallback(async (messageText: string) => {
    if (!messageText.trim() || isLoading) return

    const userMessage: ChatMessage = {
      id: 'user-' + Date.now(),
      role: 'user',
      content: messageText.trim(),
    }

    setMessages((prev) => [...prev, userMessage])
    setInputValue('')
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
    setIsLoading(true)
    setActiveAgentId(AGENT_ID)

    try {
      const result = await callAIAgent(messageText.trim(), AGENT_ID, { session_id: sessionId })

      if (result.success) {
        const parsed = parseAgentResponse(result)
        const agentMessage: ChatMessage = {
          id: 'agent-' + Date.now(),
          role: 'agent',
          content: parsed.response || 'Here are my recommendations.',
          products: parsed.products,
        }
        setMessages((prev) => [...prev, agentMessage])
      } else {
        const errorMsg = result?.error ?? result?.response?.message ?? 'Something went wrong. Please try again.'
        const agentMessage: ChatMessage = {
          id: 'agent-err-' + Date.now(),
          role: 'agent',
          content: String(errorMsg),
          isError: true,
        }
        setMessages((prev) => [...prev, agentMessage])
      }
    } catch {
      const agentMessage: ChatMessage = {
        id: 'agent-err-' + Date.now(),
        role: 'agent',
        content: 'A network error occurred. Please check your connection and try again.',
        isError: true,
      }
      setMessages((prev) => [...prev, agentMessage])
    }

    setIsLoading(false)
    setActiveAgentId(null)
  }, [isLoading, sessionId])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage(inputValue)
    }
  }

  const handlePromptChip = (prompt: string) => {
    sendMessage(prompt)
  }

  const displayedMessages = showSampleData && messages.length === 0 ? SAMPLE_MESSAGES : messages

  return (
    <ErrorBoundary>
      <div className="min-h-screen h-screen bg-background text-foreground flex flex-col relative overflow-hidden">
        {/* Header */}
        <header className="flex-shrink-0 bg-card border-b border-border/30 shadow-sm">
          <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                <FiPackage className="w-5 h-5 text-primary" />
              </div>
              <div>
                <h1 className="font-serif font-semibold text-lg tracking-wide text-foreground leading-tight">Product Advisor</h1>
                <p className="text-xs text-muted-foreground leading-tight">Find the right product for your needs</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Sample Data</span>
                <Switch
                  checked={showSampleData}
                  onCheckedChange={setShowSampleData}
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                className="flex items-center gap-1.5 text-xs"
                onClick={() => setKbOpen(!kbOpen)}
              >
                <FiBookOpen className="w-3.5 h-3.5" />
                Knowledge Base
              </Button>
            </div>
          </div>
        </header>

        {/* Main Chat Area */}
        <div className="flex-1 flex flex-col overflow-hidden relative">
          {/* KB Panel overlay */}
          <KnowledgeBasePanel isOpen={kbOpen} onClose={() => setKbOpen(false)} />

          {/* Scrollable Chat */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto">
            <div className="max-w-3xl mx-auto px-4 py-6">
              {/* Welcome state */}
              {displayedMessages.length === 0 && !isLoading && (
                <div className="flex flex-col items-center justify-center py-16">
                  <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mb-5 shadow-sm">
                    <FiPackage className="w-8 h-8 text-primary" />
                  </div>
                  <h2 className="font-serif text-2xl font-semibold text-foreground mb-2 tracking-wide">Welcome to Product Advisor</h2>
                  <p className="text-sm text-muted-foreground mb-8 text-center max-w-md leading-relaxed">
                    I can help you find the right product for your needs. Describe what you are looking for
                    and I will recommend the best options with detailed comparisons.
                  </p>
                  <div className="flex flex-wrap gap-2 justify-center max-w-lg">
                    {SUGGESTED_PROMPTS.map((prompt, idx) => (
                      <button
                        key={idx}
                        onClick={() => handlePromptChip(prompt)}
                        className="px-4 py-2 bg-card border border-border/40 rounded-full text-sm text-foreground hover:bg-secondary hover:shadow-md transition-all duration-200 shadow-sm"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Messages */}
              {displayedMessages.map((msg) => (
                <MessageBubble key={msg.id} message={msg} />
              ))}

              {/* Typing Indicator */}
              {isLoading && <TypingIndicator />}
            </div>
          </div>

          {/* Input Bar */}
          <div className="flex-shrink-0 border-t border-border/30 bg-card/80 backdrop-blur-sm">
            <div className="max-w-3xl mx-auto px-4 py-3">
              <div className="flex items-end gap-2 bg-background rounded-xl border border-border/40 shadow-sm px-3 py-2">
                <textarea
                  ref={textareaRef}
                  value={inputValue}
                  onChange={handleTextareaChange}
                  onKeyDown={handleKeyDown}
                  placeholder="Describe your need or ask about a product..."
                  rows={1}
                  disabled={isLoading}
                  className="flex-1 resize-none bg-transparent border-none outline-none text-sm text-foreground placeholder:text-muted-foreground/60 py-1 max-h-[120px] leading-relaxed"
                />
                <Button
                  size="sm"
                  onClick={() => sendMessage(inputValue)}
                  disabled={isLoading || !inputValue.trim()}
                  className="h-8 w-8 p-0 rounded-lg flex-shrink-0"
                >
                  {isLoading ? (
                    <span className="w-4 h-4 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <FiSend className="w-4 h-4" />
                  )}
                </Button>
              </div>
              <p className="text-[10px] text-muted-foreground/50 mt-1.5 text-center">
                Press Enter to send, Shift+Enter for new line
              </p>
            </div>
          </div>
        </div>

        {/* Agent Info Footer */}
        <div className="flex-shrink-0 border-t border-border/20 bg-card/50">
          <div className="max-w-4xl mx-auto px-4">
            <button
              onClick={() => setAgentInfoExpanded(!agentInfoExpanded)}
              className="w-full flex items-center justify-between py-2 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${activeAgentId ? 'bg-accent animate-pulse' : 'bg-green-500'}`} />
                <span>Product Recommendation Agent</span>
                {activeAgentId && <span className="text-accent text-[10px]">Processing...</span>}
              </div>
              {agentInfoExpanded ? <FiChevronDown className="w-3 h-3" /> : <FiChevronUp className="w-3 h-3" />}
            </button>
            {agentInfoExpanded && (
              <div className="pb-3 pt-1">
                <Separator className="mb-2 bg-border/20" />
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px]">
                  <div>
                    <span className="text-muted-foreground">Agent:</span>
                    <span className="ml-1 text-foreground">Product Recommendation Agent</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Model:</span>
                    <span className="ml-1 text-foreground">GPT-4.1</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Type:</span>
                    <span className="ml-1 text-foreground">JSON (Structured)</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Knowledge Base:</span>
                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0 ml-1">Active</Badge>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Status:</span>
                    <Badge variant={activeAgentId ? 'default' : 'secondary'} className="text-[10px] px-1.5 py-0 ml-1">
                      {activeAgentId ? 'Processing' : 'Ready'}
                    </Badge>
                  </div>
                  <div>
                    <span className="text-muted-foreground">ID:</span>
                    <span className="ml-1 text-foreground font-mono text-[10px]">{AGENT_ID.slice(0, 12)}...</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </ErrorBoundary>
  )
}
