import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, Subject, map } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  EvaluateRequest,
  EvaluateResponse,
  ComprehensionSkipStatus,
  Library40Overview,
  ReaderCapital,
  ReadingSession,
  SkipQuestionResponse
} from '../models/library40.model';

@Injectable({
  providedIn: 'root'
})
export class Library40Service {
  private readonly capitalUpdated = new Subject<void>();
  readonly capitalUpdated$ = this.capitalUpdated.asObservable();

  constructor(private http: HttpClient) {}

  getOverview(): Observable<Library40Overview> {
    return this.http.get<Library40Overview>(`${environment.apiUrl}/library40/overview`);
  }

  getCapital(): Observable<ReaderCapital> {
    return this.http.get<ReaderCapital>(`${environment.apiUrl}/library40/capital`);
  }

  getPendingSessions(): Observable<ReadingSession[]> {
    return this.http
      .get<{ sessions: ReadingSession[] }>(`${environment.apiUrl}/library40/sessions/pending`)
      .pipe(map((response) => response.sessions ?? []));
  }

  startReading(bookId: number, mode: 'fisico' | 'virtual'): Observable<ReadingSession> {
    return this.http
      .post<{ session: ReadingSession }>(`${environment.apiUrl}/library40/sessions/start`, {
        book_id: bookId,
        mode
      })
      .pipe(map((response) => response.session));
  }

  returnReading(bookId: number): Observable<ReadingSession> {
    return this.http
      .post<{ session: ReadingSession }>(`${environment.apiUrl}/library40/sessions/return`, {
        book_id: bookId
      })
      .pipe(map((response) => response.session));
  }

  notifyCapitalUpdated(): void {
    this.capitalUpdated.next();
  }

  /** El servidor usa LLM_API_KEY / LLM_PROVIDER. Ver server/.env.example. */
  evaluate(body: EvaluateRequest): Observable<EvaluateResponse> {
    return this.http.post<EvaluateResponse>(`${environment.apiUrl}/comprehension/evaluate`, body);
  }

  getSkipStatus(): Observable<ComprehensionSkipStatus> {
    return this.http.get<ComprehensionSkipStatus>(`${environment.apiUrl}/comprehension/skip-status`);
  }

  skipQuestion(body: { session_id?: number; answered_questions: number }): Observable<SkipQuestionResponse> {
    return this.http.post<SkipQuestionResponse>(`${environment.apiUrl}/comprehension/skip`, body);
  }
}
