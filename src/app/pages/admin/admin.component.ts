import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { BookService } from '../../services/book';
import { BOOK_CATEGORIES, BOOK_CONDITIONS, Book, SHELF_LOCATION } from '../../models/book';
import {
  AdminActivityItem,
  AdminBookRow,
  AdminUserRow,
  DashboardService
} from '../../services/dashboard.service';
import { SHELF_CARDS, ShelfLiveService, ShelfLiveState } from '../../services/shelf-live.service';

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './admin.component.html',
  styleUrl: './admin.component.scss'
})
export class AdminComponent implements OnInit, OnDestroy {
  loading = true;
  error = '';
  resumen = { usuarios: 0, libros: 0 };
  actividades: AdminActivityItem[] = [];
  usuarios: AdminUserRow[] = [];
  libros: AdminBookRow[] = [];
  readonly categorias = BOOK_CATEGORIES;
  readonly condiciones = BOOK_CONDITIONS;
  readonly shelfLocation = SHELF_LOCATION;
  nuevoLibro = {
    title: '',
    author: '',
    category: BOOK_CATEGORIES[0],
    condition: BOOK_CONDITIONS[2].value,
    description: ''
  };
  portada: File | null = null;
  creandoLibro = false;
  eliminandoLibroId: number | null = null;
  mensajeLibros = '';
  errorLibros = '';
  live: ShelfLiveState = {
    connected: false,
    deviceOnline: false,
    peso: null,
    mov: false,
    oscuro: false,
    rfid: false,
    uid: '',
    presentes: '1111',
    result: '',
    message: '',
    exchangeId: null
  };
  readonly tarjetas = SHELF_CARDS;

  private timer?: ReturnType<typeof setInterval>;
  private liveSub?: Subscription;
  private eventSub?: Subscription;

  constructor(
    private dashboardService: DashboardService,
    private shelfLive: ShelfLiveService,
    private bookService: BookService
  ) {}

  ngOnInit(): void {
    this.load();
    this.timer = setInterval(() => this.load(false), 20000);
    this.liveSub = this.shelfLive.state$.subscribe((state) => {
      this.live = state;
    });
    this.eventSub = this.shelfLive.events$.subscribe(() => this.load(false));
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.liveSub?.unsubscribe();
    this.eventSub?.unsubscribe();
  }

  formatWhen(value: string | null): string {
    if (!value) return 'Sin registro';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Sin registro';
    return new Intl.DateTimeFormat('es-MX', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    }).format(date);
  }

  estadoLibro(estado: string): string {
    const labels: Record<string, string> = {
      disponible: 'Disponible',
      en_intercambio: 'En préstamo',
      intercambiado: 'Prestado',
      pausado: 'Pausado'
    };
    return labels[estado] || estado;
  }

  enEstante(index: number): boolean {
    return (this.live.presentes || '1111').charAt(index) !== '0';
  }

  seleccionarPortada(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    input.value = '';
    this.errorLibros = '';
    if (!file) {
      this.portada = null;
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      this.errorLibros = 'La portada debe ser JPG, PNG o WEBP.';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      this.errorLibros = 'La portada no puede superar 5 MB.';
      return;
    }
    this.portada = file;
  }

  darDeAltaLibro(): void {
    if (this.creandoLibro) return;
    this.errorLibros = '';
    this.mensajeLibros = '';

    const title = this.nuevoLibro.title.trim();
    const author = this.nuevoLibro.author.trim();
    const description = this.nuevoLibro.description.trim();
    if (title.length < 3 || title.length > 100 || author.length < 2 || author.length > 100) {
      this.errorLibros = 'Revisa el título (3–100 caracteres) y el autor (2–100 caracteres).';
      return;
    }
    if (description.length < 20 || description.length > 1000) {
      this.errorLibros = 'La descripción debe tener entre 20 y 1000 caracteres.';
      return;
    }

    const book: Omit<Book, 'id' | 'createdAt'> = {
      title,
      author,
      category: this.nuevoLibro.category,
      condition: this.nuevoLibro.condition,
      description,
      location: this.shelfLocation
    };
    this.creandoLibro = true;
    this.bookService.addBook(book, this.portada).subscribe({
      next: () => {
        this.creandoLibro = false;
        this.nuevoLibro = {
          title: '',
          author: '',
          category: BOOK_CATEGORIES[0],
          condition: BOOK_CONDITIONS[2].value,
          description: ''
        };
        this.portada = null;
        this.mensajeLibros = 'Libro dado de alta correctamente.';
        this.load(false);
      },
      error: (error: { error?: { message?: string } }) => {
        this.creandoLibro = false;
        this.errorLibros = error.error?.message || 'No se pudo dar de alta el libro.';
      }
    });
  }

  darDeBajaLibro(book: AdminBookRow): void {
    if (this.eliminandoLibroId !== null) return;
    if (!window.confirm(`¿Dar de baja "${book.titulo}"? Ya no aparecerá en el catálogo.`)) return;

    this.errorLibros = '';
    this.mensajeLibros = '';
    this.eliminandoLibroId = book.id;
    this.bookService.deleteBook(book.id).subscribe({
      next: () => {
        this.eliminandoLibroId = null;
        this.mensajeLibros = `Se dio de baja "${book.titulo}".`;
        this.libros = this.libros.filter((item) => item.id !== book.id);
        this.resumen = { ...this.resumen, libros: Math.max(0, this.resumen.libros - 1) };
        this.load(false);
      },
      error: (error: { error?: { message?: string } }) => {
        this.eliminandoLibroId = null;
        this.errorLibros = error.error?.message || 'No se pudo dar de baja el libro.';
      }
    });
  }

  private load(showSpinner = true): void {
    if (showSpinner) this.loading = true;
    this.dashboardService.getAdminActivity().subscribe({
      next: (data) => {
        this.resumen = data.resumen || this.resumen;
        this.actividades = data.actividades || [];
        this.usuarios = data.usuarios || [];
        this.libros = data.libros || [];
        const vacio = !this.usuarios.length && !this.libros.length;
        this.error = vacio
          ? 'No se pudo cargar la actividad. Entra de nuevo con la cuenta administradora.'
          : '';
        this.loading = false;
      },
      error: () => {
        this.error = 'No se pudo cargar la actividad. Entra de nuevo con la cuenta administradora.';
        this.loading = false;
      }
    });
  }
}
