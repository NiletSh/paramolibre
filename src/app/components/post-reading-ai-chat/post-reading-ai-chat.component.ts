import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { ChatTurn, EvaluateResponse, ReadingSession } from '../../models/library40.model';
import { Library40Service } from '../../services/library40.service';
import { ReaderLoansService } from '../../services/reader-loans.service';
import { ShelfLiveService } from '../../services/shelf-live.service';

@Component({
  selector: 'app-post-reading-ai-chat',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './post-reading-ai-chat.component.html',
  styleUrl: './post-reading-ai-chat.component.scss'
})
export class PostReadingAIChatComponent implements OnInit, OnDestroy {
  pending: ReadingSession[] = [];
  dismissed = false;
  open = false;
  active: ReadingSession | null = null;
  messages: ChatTurn[] = [];
  draft = '';
  sending = false;
  error = '';
  pendingError = '';
  result: EvaluateResponse | null = null;
  answeredBefore = 0;
  skippedQuestions = 0;
  skipsRemaining = 0;
  skipStatusLoading = true;
  skipStatusLoaded = false;
  skipStatusError = '';

  private userSub?: Subscription;
  private returnSub?: Subscription;
  private shelfSub?: Subscription;

  constructor(
    private auth: AuthService,
    private library40: Library40Service,
    private loans: ReaderLoansService,
    private shelfLive: ShelfLiveService
  ) {}

  ngOnInit(): void {
    this.returnSub = this.loans.returnRequests.subscribe((session) => this.start(session));
    this.shelfSub = this.shelfLive.events$.subscribe((state) => {
      if (state.result !== 'placed') return;
      if (state.bookId) this.loans.remove(String(state.bookId));
      this.dismissed = false;
      this.loadPending();
    });
    this.userSub = this.auth.currentUser$.subscribe((user) => {
      if (!user) {
        this.pending = [];
        this.pendingError = '';
        this.open = false;
        this.skipsRemaining = 0;
        this.skipStatusLoading = false;
        this.skipStatusLoaded = false;
        return;
      }
      this.loadPending();
      this.loadSkipStatus();
    });
  }

  ngOnDestroy(): void {
    this.userSub?.unsubscribe();
    this.returnSub?.unsubscribe();
    this.shelfSub?.unsubscribe();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open && !this.sending) this.close();
  }

  get invite(): ReadingSession | null {
    return this.pending[0] ?? null;
  }

  get userTurns(): number {
    return this.messages.filter((message) => message.role === 'user').length;
  }

  get questionLabel(): string {
    return `Pregunta ${Math.min(this.answeredBefore + this.userTurns + this.skippedQuestions + 1, 2)} de 2`;
  }

  start(session: ReadingSession): void {
    this.active = session;
    this.messages = [];
    this.result = null;
    this.error = '';
    this.draft = '';
    this.answeredBefore = Number(session.comprehension_questions_answered || 0);
    this.skippedQuestions = Number(session.comprehension_questions_skipped || 0);
    this.open = true;
    this.ask();
  }

  close(): void {
    const finished = Boolean(this.result?.done);
    this.open = false;
    this.sending = false;
    if (finished) this.loadPending();
  }

  later(): void {
    this.dismissed = true;
  }

  onEnter(event: Event): void {
    const keyboard = event as KeyboardEvent;
    if (keyboard.shiftKey) return;
    keyboard.preventDefault();
    this.send();
  }

  send(): void {
    const text = this.draft.trim();
    if (!text || this.sending || this.result || this.answeredBefore + this.userTurns + this.skippedQuestions >= 2) return;
    this.draft = '';
    this.messages = [...this.messages, { role: 'user', content: text }];
    this.ask();
  }

  skipQuestion(): void {
    if (!this.active || this.sending || this.result || this.skipStatusLoading) return;
    if (this.skipStatusLoaded && this.skipsRemaining < 1) return;
    if (this.answeredBefore + this.userTurns + this.skippedQuestions >= 2) return;

    this.sending = true;
    this.error = '';
    const request = {
      session_id: this.active.id,
      answered_questions: this.answeredBefore + this.userTurns
    };
    this.library40.skipQuestion(request).subscribe({
      next: (response) => {
        this.sending = false;
        this.skipsRemaining = response.skips_remaining;
        this.skipStatusLoaded = true;
        this.skipStatusError = '';
        this.skippedQuestions += 1;

        if (response.omitted) {
          this.result = {
            done: true,
            omitted: true,
            provider: 'stored',
            reply: null,
            ai_qualitative_summary: 'Omitiste las dos preguntas de esta lectura. Quedó registrada sin puntaje.',
            points_awarded: 0
          };
          return;
        }

        this.messages = [
          ...this.messages,
          { role: 'assistant', content: 'Está bien, seguimos con otra pregunta del libro.' }
        ];
        this.ask();
      },
      error: (error: { error?: { message?: string } }) => {
        this.sending = false;
        this.error = error?.error?.message || 'No se pudo omitir esta pregunta.';
        if (error?.error?.message?.includes('dos oportunidades')) {
          this.skipsRemaining = 0;
          this.skipStatusLoaded = true;
        }
      }
    });
  }

  private loadPending(): void {
    this.library40.getPendingSessions().subscribe({
      next: (sessions) => {
        this.pending = sessions;
        this.pendingError = '';
        if (!sessions.length) this.dismissed = false;
      },
      error: () => {
        this.pending = [];
        this.pendingError = 'No se pudieron cargar las lecturas pendientes. Revisa tu conexión e inténtalo de nuevo.';
      }
    });
  }

  private loadSkipStatus(): void {
    this.skipStatusLoading = true;
    this.skipStatusLoaded = false;
    this.skipStatusError = '';
    this.library40.getSkipStatus().subscribe({
      next: (status) => {
        this.skipsRemaining = status.skips_remaining;
        this.skipStatusLoading = false;
        this.skipStatusLoaded = true;
      },
      error: () => {
        this.skipStatusLoading = false;
        this.skipStatusLoaded = false;
        this.skipStatusError = 'No se pudo consultar cuántas omisiones te quedan.';
      }
    });
  }

  private ask(): void {
    if (!this.active) return;
    this.sending = true;
    this.error = '';
    this.library40.evaluate({
      session_id: this.active.id,
      title: this.active.title || '',
      author: this.active.author || '',
      answered_questions: this.answeredBefore + this.userTurns,
      messages: this.messages
    }).subscribe({
      next: (response) => {
        this.sending = false;
        if (response.done) {
          this.result = response;
          if (Number(response.points_awarded || 0) > 0) this.library40.notifyCapitalUpdated();
          return;
        }
        if (response.reply) {
          this.messages = [...this.messages, { role: 'assistant', content: response.reply }];
        }
      },
      error: (error: { error?: { message?: string } }) => {
        this.sending = false;
        this.error = error?.error?.message || 'No se pudo continuar la conversación.';
      }
    });
  }
}
