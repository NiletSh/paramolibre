import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AuthService } from '../../core/services/auth.service';
import { PerfilService } from '../../services/perfil.service';
import { DashboardActivity, DashboardBook, DashboardService } from '../../services/dashboard.service';
import { BookService } from '../../services/book';
import { Book, SHELF_LOCATION } from '../../models/book';
import { ReaderCapital } from '../../models/library40.model';
import { Library40Service } from '../../services/library40.service';
import { ReaderLoan, ReaderLoansService } from '../../services/reader-loans.service';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterLink, MatIconModule, MatSnackBarModule],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss'
})
export class DashboardComponent implements OnInit, OnDestroy {
  userName = 'Lector';
  loading = true;
  readerCode = '';
  capital: ReaderCapital = { points: 0, level: 1, finished: 0, comprehension: null, points_to_next: 300 };
  readonly shelfLocation = SHELF_LOCATION;

  stats = [
    { label: 'En préstamo', value: 0, icon: 'menu_book', tone: 'gold', link: '/dashboard' },
    { label: 'Devueltos', value: 0, icon: 'inventory_2', tone: 'forest', link: '/dashboard' }
  ];

  recentBooks: Array<DashboardBook & { cover: string }> = [];
  activities: DashboardActivity[] = [];
  loans: ReaderLoan[] = [];
  private loansSub?: Subscription;
  private capitalSub?: Subscription;
  returningLoanId: string | null = null;

  quickActions = [
    { label: 'Explorar catalogo', description: 'Encuentra tu siguiente lectura', icon: 'explore', link: '/catalogo', tone: 'catalog' },
    { label: 'Ver el estante', description: 'Ahí se prestan y se devuelven los libros', icon: 'inventory_2', link: '/catalogo', tone: 'proposals' },
    { label: 'Editar perfil', description: 'Actualiza tus datos', icon: 'manage_accounts', link: '/perfil', tone: 'profile' }
  ];

  constructor(
    private authService: AuthService,
    private perfilService: PerfilService,
    private dashboardService: DashboardService,
    private bookService: BookService,
    private library40: Library40Service,
    private readerLoans: ReaderLoansService,
    private snackBar: MatSnackBar
  ) {}

  ngOnDestroy(): void {
    this.loansSub?.unsubscribe();
    this.capitalSub?.unsubscribe();
  }

  ngOnInit(): void {
    this.loansSub = this.readerLoans.loans$.subscribe((loans) => {
      this.loans = loans;
      this.syncLoanStat();
    });
    const user = this.authService.getCurrentUser();
    if (user?.nombre) {
      this.userName = user.nombre.split(' ')[0];
    }
    if (user?.id) {
      this.readerCode = `PL-${user.id}`;
    }
    this.loadCapital();
    this.capitalSub = this.library40.capitalUpdated$.subscribe(() => this.loadCapital());

    this.perfilService.getPerfil().subscribe({
      next: (profile) => {
        this.userName = profile.nombre?.split(' ')[0] || 'Lector';
        this.loadMyBooks(profile.id);
      },
      error: () => {
        if (user?.id) {
          this.loadMyBooks(user.id);
        }
      }
    });

    this.loadDashboard();
  }

  returnLoan(loan: ReaderLoan): void {
    if (this.returningLoanId) return;
    this.returningLoanId = loan.bookId;
    this.library40.returnReading(Number(loan.bookId)).subscribe({
      next: (session) => {
        this.returningLoanId = null;
        this.readerLoans.remove(loan.bookId);
        this.readerLoans.askReturn(session);
      },
      error: (error) => {
        this.returningLoanId = null;
        this.snackBar.open(error?.error?.message || 'No se pudo registrar la devolución.', 'Cerrar', {
          duration: 5000,
          panelClass: ['snackbar-error']
        });
      }
    });
  }

  private loadCapital(): void {
    this.library40.getCapital().subscribe({
      next: (capital) => {
        this.capital = capital;
      }
    });
  }

  loanDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('es-MX', { day: 'numeric', month: 'long' });
  }

  getStatusLabel(status: string): string {
    const labels: Record<string, string> = {
      available: 'Disponible',
      exchanged: 'Prestado',
      reserved: 'Reservado'
    };
    return labels[status] || status;
  }

  private syncLoanStat(): void {
    const loaned = this.stats.find((stat) => stat.label === 'En préstamo');
    if (loaned && loaned.value < this.loans.length) {
      loaned.value = this.loans.length;
    }
  }

  private loadDashboard(): void {
    this.loading = true;
    this.dashboardService.getDashboard().subscribe({
      next: (data) => {
        this.stats = [
          { ...this.stats[0], value: data.stats.librosPublicados },
          { ...this.stats[1], value: Math.max(data.stats.enPrestamo, this.loans.length) },
          { ...this.stats[2], value: data.stats.devueltos }
        ];
        this.activities = data.activities;
        this.loading = false;
      },
      error: () => {
        this.recentBooks = [];
        this.activities = [];
        this.loading = false;
      }
    });
  }

  private loadMyBooks(userId: number): void {
    this.bookService.getBooksByUser(userId).subscribe({
      next: (books) => {
        this.recentBooks = books.map((book, index) => ({
          ...this.toDashboardBook(book),
          cover: this.getBookCover(this.toDashboardBook(book), index)
        }));
      },
      error: () => {
        this.recentBooks = [];
      }
    });
  }

  private toDashboardBook(book: Book): DashboardBook {
    return {
      id: Number(book.id || 0),
      title: book.title,
      author: book.author,
      status: book.status || 'available',
      imageUrl: book.imageUrl
    };
  }

  private getBookCover(book: DashboardBook, index: number): string {
    if (book.imageUrl) {
      return `url("${book.imageUrl}") center / cover no-repeat`;
    }

    const covers = [
      'linear-gradient(135deg, #352C25 0%, #A65338 100%)',
      'linear-gradient(135deg, #8A3F2A 0%, #d58a14 100%)',
      'linear-gradient(135deg, #241E1A 0%, #68734A 100%)'
    ];
    return covers[index % covers.length];
  }
}
