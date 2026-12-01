import { Component, HostBinding, HostListener, Input } from '@angular/core';

@Component({
  selector: 'ptcg-hover-highlight',
  templateUrl: './hover-highlight.component.html',
  styleUrls: ['./hover-highlight.component.scss']
})
export class HoverHighlightComponent {

  @Input()
  public enabled: boolean;

  @HostBinding('attr.role')
  public get role(): string | null {
    return this.enabled ? 'button' : null;
  }

  @HostBinding('attr.tabindex')
  public get tabIndex(): number | null {
    return this.enabled ? 0 : null;
  }

  @HostListener('keydown.enter', ['$event'])
  @HostListener('keydown.space', ['$event'])
  public activate(event: KeyboardEvent) {
    if (this.enabled && event.target === event.currentTarget) {
      event.preventDefault();
      (event.currentTarget as HTMLElement).click();
    }
  }

}
