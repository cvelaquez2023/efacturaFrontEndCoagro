/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { HttpErrorResponse } from "@angular/common/http";
import { Component, Inject } from "@angular/core";
import { AbstractControl, FormBuilder, FormGroup, Validators } from "@angular/forms";
import { MAT_DIALOG_DATA, MatDialogRef } from "@angular/material/dialog";
import { IRolUsuario, ROLES_WEB, rolDe } from "@app/config/roles-usuario";
import {
  IRequestEditarUser,
  IRequestGuardarUser,
} from "@app/modules/auth/services/api/user-api-model-interface";
import { UserApiService } from "@app/modules/auth/services/api/user-api.service";
import { SnotifyPosition, SnotifyService } from "ng-snotify";

@Component({
  selector: "app-crear-usuario",
  templateUrl: "./crear-usuario.component.html",
  styleUrls: ["./crear-usuario.component.scss"],
})
export class CrearUsuarioComponent {
  usuarioForm!: FormGroup;
  actionBtn = "Guardar";
  guardando = false;
  /** Roles asignables; si el usuario tiene uno que no es web (p. ej. RUTA) se agrega para no perderlo. */
  roles: IRolUsuario[] = ROLES_WEB;

  constructor(
    private _formBuilder: FormBuilder,
    private _userApiService: UserApiService,
    private _snotifyService: SnotifyService,
    // eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types, @typescript-eslint/no-explicit-any
    @Inject(MAT_DIALOG_DATA) public ediData: any,
    private _dialogRef: MatDialogRef<CrearUsuarioComponent>
  ) {
    this._loadFormGroup();
  }

  get esEdicion(): boolean {
    return !!this.ediData;
  }

  get rolSeleccionado(): IRolUsuario | undefined {
    return rolDe(this.rolField.value as string);
  }

  private _loadFormGroup(): void {
    this.usuarioForm = this._formBuilder.group({
      email: ["", [Validators.required, Validators.email]],
      nombres: ["", [Validators.required]],
      // En edición la contraseña es opcional: vacía = se queda la actual.
      // El backend exige al menos 6 caracteres.
      password: ["", this.esEdicion ? [Validators.minLength(6)] : [Validators.required, Validators.minLength(6)]],
      rol: ["", [Validators.required]],
      activo: [true, [Validators.required]],
    });
    if (this.esEdicion) {
      this.actionBtn = "Guardar cambios";
      const rolActual = rolDe(this.ediData.rol as string);
      if (rolActual && !this.roles.includes(rolActual)) this.roles = [...this.roles, rolActual];
      this.usuarioForm.patchValue({
        email: this.ediData.email,
        nombres: this.ediData.nombres,
        activo: !!this.ediData.activo,
        // Se normaliza al código que entiende el backend (p. ej. "FAC01" -> "FAC").
        rol: rolActual?.codigo ?? "",
      });
      this.emailField.disable();
    }
  }

  clickSave(): void {
    if (this.usuarioForm.invalid) {
      this.usuarioForm.markAllAsTouched();
      const mensaje = this.passwordField.hasError("minlength")
        ? "La contraseña debe tener al menos 6 caracteres"
        : "Complete los campos requeridos";
      this._snotifyService.error(mensaje, { position: SnotifyPosition.rightTop });
      return;
    }
    if (!this.esEdicion) {
      const sendUser: IRequestGuardarUser = {
        email: String(this.emailField.value).trim().toLowerCase(),
        nombres: String(this.nombreField.value).trim(),
        password: this.passwordField.value as string,
        activo: this.activoFiel.value as boolean,
        rol: this.rolField.value as string,
      };
      this._save(sendUser);
    } else {
      const sendUser: IRequestEditarUser = {
        nombres: String(this.nombreField.value).trim(),
        activo: this.activoFiel.value as boolean,
        rol: this.rolField.value as string,
      };
      const password = String(this.passwordField.value ?? "");
      if (password) sendUser.password = password;
      this._edit(Number(this.ediData.usuario_id), sendUser);
    }
  }

  private _save(usuario: IRequestGuardarUser): void {
    this.guardando = true;
    this._userApiService.postUsuario(usuario).subscribe({
      next: (response) => {
        this.guardando = false;
        if (response.success === true) {
          this._snotifyService.info("El usuario se registró con éxito", { position: SnotifyPosition.rightTop });
          this._dialogRef.close("save");
        } else {
          this._snotifyService.error(response.errors?.[0] ?? "No se pudo registrar el usuario", {
            position: SnotifyPosition.rightTop,
          });
        }
      },
      error: () => (this.guardando = false),
    });
  }

  private _edit(id: number, usuario: IRequestEditarUser): void {
    this.guardando = true;
    this._userApiService.putUsuario(id, usuario).subscribe({
      next: (response) => {
        this.guardando = false;
        if (response.success === true) {
          this._snotifyService.info(
            "Usuario actualizado. Si tiene sesión abierta, debe cerrar sesión y volver a entrar para ver su nuevo menú.",
            { position: SnotifyPosition.rightTop, timeout: 7000 }
          );
          this._dialogRef.close("edit");
        } else {
          this._snotifyService.error(response.errors?.[0] ?? "No se pudo actualizar el usuario", {
            position: SnotifyPosition.rightTop,
          });
        }
      },
      error: (err: HttpErrorResponse) => {
        this.guardando = false;
        const mensaje =
          err.status === 404
            ? "El servidor todavía no permite editar usuarios (falta publicar PUT /auth/usuario en el backend)."
            : "No se pudo actualizar el usuario.";
        this._snotifyService.error(mensaje, { position: SnotifyPosition.rightTop, timeout: 8000 });
      },
    });
  }

  get emailField(): AbstractControl {
    return this.usuarioForm.get("email")!;
  }
  get nombreField(): AbstractControl {
    return this.usuarioForm.get("nombres")!;
  }
  get passwordField(): AbstractControl {
    return this.usuarioForm.get("password")!;
  }
  get rolField(): AbstractControl {
    return this.usuarioForm.get("rol")!;
  }
  get activoFiel(): AbstractControl {
    return this.usuarioForm.get("activo")!;
  }
}
