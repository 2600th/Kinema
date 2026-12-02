import type { Disposable } from "@core/types";
import { TouchButton } from "./TouchButton";
import { ICON_CROUCH, ICON_INTERACT, ICON_JUMP, ICON_PAUSE, ICON_SPRINT } from "./touchIcons";
import { VirtualJoystick } from "./VirtualJoystick";
import "./touch-controls.css";

/** Touch input state compatible with InputManager merging. */
export interface TouchInputState {
  moveX: number;
  moveY: number;
  lookDX: number;
  lookDY: number;
  vehicleVertical: number;
  jump: boolean;
  jumpPressed: boolean;
  interact: boolean;
  interactPressed: boolean;
  crouch: boolean;
  crouchPressed: boolean;
  sprint: boolean;
  active: boolean;
}

const TOUCH_LOOK_SENSITIVITY = 4;

/**
 * Orchestrator that creates and manages all touch widgets.
 * Lays out movement joystick (left), look joystick (right),
 * and action buttons (right side).
 */
export class TouchControlsManager implements Disposable {
  private root: HTMLDivElement;
  private moveJoystick: VirtualJoystick;
  private lookJoystick: VirtualJoystick;
  private jumpButton: TouchButton;
  private interactButton: TouchButton;
  private crouchButton: TouchButton;
  private sprintButton: TouchButton;
  private pauseButton: HTMLButtonElement;

  private prevJump = false;
  private prevInteract = false;
  private prevCrouch = false;

  constructor(
    container: HTMLElement,
    private onPause: () => void,
  ) {
    // Create a fixed overlay container for all touch controls
    this.root = document.createElement("div");
    this.root.className = "touch-controls-container";
    container.appendChild(this.root);

    // Touch has no Escape key, so the pause menu gets its own button in the top band.
    this.pauseButton = document.createElement("button");
    this.pauseButton.type = "button";
    this.pauseButton.className = "touch-pause";
    this.pauseButton.setAttribute("aria-label", "Pause");
    this.pauseButton.innerHTML = ICON_PAUSE;
    this.pauseButton.addEventListener("click", this.onPause);
    this.root.appendChild(this.pauseButton);
    document.documentElement.classList.add("touch-ui");

    // -- Left side: movement joystick --
    const leftZone = document.createElement("div");
    leftZone.className = "touch-zone touch-zone--left";
    this.root.appendChild(leftZone);

    this.moveJoystick = new VirtualJoystick(leftZone, {
      size: 140,
      fixed: false,
      deadzone: 0.1,
    });

    // Sprint button near left joystick
    const sprintZone = document.createElement("div");
    sprintZone.className = "touch-zone touch-zone--sprint";
    this.root.appendChild(sprintZone);

    this.sprintButton = new TouchButton(sprintZone, {
      icon: ICON_SPRINT,
      label: "Sprint",
      size: 52,
      className: "touch-btn--sprint",
      hold: true,
    });

    // -- Right side: look joystick --
    const rightZone = document.createElement("div");
    rightZone.className = "touch-zone touch-zone--right";
    this.root.appendChild(rightZone);

    this.lookJoystick = new VirtualJoystick(rightZone, {
      size: 140,
      fixed: false,
      deadzone: 0.08,
    });

    // -- Right side: action buttons --
    const btnZone = document.createElement("div");
    btnZone.className = "touch-zone touch-zone--buttons";
    this.root.appendChild(btnZone);

    this.jumpButton = new TouchButton(btnZone, {
      icon: ICON_JUMP,
      label: "Jump",
      size: 72,
      className: "touch-btn--jump",
    });

    this.interactButton = new TouchButton(btnZone, {
      icon: ICON_INTERACT,
      label: "Interact",
      size: 54,
      className: "touch-btn--interact",
    });

    this.crouchButton = new TouchButton(btnZone, {
      icon: ICON_CROUCH,
      label: "Crouch",
      size: 54,
      className: "touch-btn--crouch",
    });
  }

  /** Get merged touch input state compatible with InputManager. */
  getInputState(): TouchInputState {
    const move = this.moveJoystick.getState();
    const look = this.lookJoystick.getState();
    const jump = this.jumpButton.getState();
    const interact = this.interactButton.getState();
    const crouch = this.crouchButton.getState();
    const sprint = this.sprintButton.getState();

    const jumpHeld = jump.held || jump.pressed;
    const interactHeld = interact.held || interact.pressed;
    const crouchHeld = crouch.held || crouch.pressed;

    const jumpPressed = jumpHeld && !this.prevJump;
    const interactPressed = interactHeld && !this.prevInteract;
    const crouchPressed = crouchHeld && !this.prevCrouch;

    this.prevJump = jumpHeld;
    this.prevInteract = interactHeld;
    this.prevCrouch = crouchHeld;

    const active = move.active || look.active || jumpHeld || interactHeld || crouchHeld || sprint.held;

    return {
      // Invert Y: joystick down (positive y) = backward (negative moveY)
      moveX: move.x,
      moveY: -move.y,
      lookDX: look.x * TOUCH_LOOK_SENSITIVITY,
      lookDY: look.y * TOUCH_LOOK_SENSITIVITY,
      vehicleVertical: -look.y,
      jump: jumpHeld,
      jumpPressed,
      interact: interactHeld,
      interactPressed,
      crouch: crouchHeld,
      crouchPressed,
      sprint: sprint.held,
      active,
    };
  }

  /** Show all touch controls. */
  show(): void {
    this.root.style.display = "";
    document.documentElement.classList.add("touch-ui");
  }

  /** Hide all touch controls. */
  hide(): void {
    this.root.style.display = "none";
    document.documentElement.classList.remove("touch-ui");
  }

  get visible(): boolean {
    return this.root.style.display !== "none";
  }

  dispose(): void {
    this.moveJoystick.dispose();
    this.lookJoystick.dispose();
    this.jumpButton.dispose();
    this.interactButton.dispose();
    this.crouchButton.dispose();
    this.sprintButton.dispose();
    this.pauseButton.removeEventListener("click", this.onPause);
    document.documentElement.classList.remove("touch-ui");
    this.root.remove();
  }
}
