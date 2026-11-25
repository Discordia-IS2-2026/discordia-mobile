import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MarkdownPreview } from "../src/components/MarkdownPreview";
import { MessageMarkdown } from "../src/components/MessageMarkdown";

vi.mock("react-native", () => import("./nativeTestHost"));

afterEach(cleanup);

const renderText = (value: string, key: string) => (
  <span data-leaf key={key}>
    {value}
  </span>
);

describe("markdown en los mensajes (mobile)", () => {
  it("sin formato, el texto pasa entero por renderText", () => {
    const { container } = render(
      <MessageMarkdown content={"hola\nmundo"} renderText={renderText} />,
    );
    expect(container.querySelectorAll("[data-leaf]")).toHaveLength(1);
    expect(container).toHaveTextContent("hola mundo");
  });

  it("saca las marcas de negrita, cursiva, tachado y código", () => {
    const { container } = render(
      <MessageMarkdown
        content="**fuerte** *suave* ~~viejo~~ `x = 1`"
        renderText={renderText}
      />,
    );
    expect(container).toHaveTextContent("fuerte suave viejo x = 1");
    expect(container.textContent).not.toMatch(/[*~`]/);
  });

  it("el bloque de código conserva el texto y no aplica formato adentro", () => {
    const { container } = render(
      <MessageMarkdown
        content={'```python\nprint("**hola**")\n```'}
        renderText={renderText}
      />,
    );
    expect(screen.getByLabelText("Código python")).toHaveTextContent('print("**hola**")');
    expect(container.querySelectorAll("[data-leaf]")).toHaveLength(0);
  });

  it("el spoiler está tapado hasta que se toca", () => {
    render(<MessageMarkdown content="final: ||muere||" renderText={renderText} />);
    const spoiler = screen.getByRole("button");
    expect(spoiler).toHaveTextContent("muere");
    expect(spoiler.querySelector("[data-leaf]")).toBeNull();
    fireEvent.click(spoiler);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText("muere")).toHaveAttribute("data-leaf");
  });

  it("las citas pierden el >", () => {
    const { container } = render(
      <MessageMarkdown content={"> cita\nrespuesta"} renderText={renderText} />,
    );
    expect(container).toHaveTextContent("cita");
    expect(container.textContent).not.toContain(">");
  });
});

describe("vista previa en el composer (mobile)", () => {
  it("solo aparece si el borrador tiene formato", () => {
    const { rerender } = render(<MarkdownPreview text="hola" />);
    expect(screen.queryByLabelText("Vista previa del mensaje")).toBeNull();
    rerender(<MarkdownPreview text="**hola** `x`" />);
    const preview = screen.getByLabelText("Vista previa del mensaje");
    expect(preview).toHaveTextContent("hola x");
    expect(preview.textContent).not.toMatch(/[*`]/);
  });
});
