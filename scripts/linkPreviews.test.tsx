import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Linking } from "react-native";

import type { MessageEmbed } from "@discordia/core";

import { CustomEmojiText } from "../src/components/CustomEmoji";
import { MessageEmbeds } from "../src/components/MessageEmbeds";

vi.mock("react-native", () => import("./nativeTestHost"));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("links en el texto (mobile)", () => {
  it("las URLs se tocan y abren el navegador; el resto queda como texto", () => {
    const openURL = vi.spyOn(Linking, "openURL");
    render(<CustomEmojiText value="mirá https://github.com/discordia, está bueno" />);
    const link = screen.getByRole("link", { name: "https://github.com/discordia" });
    fireEvent.click(link);
    expect(openURL).toHaveBeenCalledWith("https://github.com/discordia");
    expect(screen.getByText(/está bueno/)).toBeInTheDocument();
  });

  it("sin URLs no hay links", () => {
    render(<CustomEmojiText value="hola mundo" />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("hola mundo")).toBeInTheDocument();
  });
});

describe("vistas previas de links (mobile)", () => {
  const card: MessageEmbed = {
    type: "link",
    url: "https://github.com/discordia",
    siteName: "GitHub",
    title: "discordia",
    description: "Mensajería por comunidades",
    image: { url: "https://img.example.com/cover.png", width: 1200, height: 630 },
  };

  it("muestra sitio, título, descripción e imagen, y abre el link al tocarla", () => {
    const openURL = vi.spyOn(Linking, "openURL");
    render(<MessageEmbeds embeds={[card]} />);
    const preview = screen.getByRole("button", { name: "Vista previa: discordia" });
    expect(preview).toHaveTextContent("GitHub");
    expect(preview).toHaveTextContent("Mensajería por comunidades");
    expect(preview.querySelector("img")).toHaveAttribute("src", "https://img.example.com/cover.png");
    fireEvent.click(preview);
    expect(openURL).toHaveBeenCalledWith("https://github.com/discordia");
  });

  it("un link a una imagen muestra solo la imagen", () => {
    render(
      <MessageEmbeds
        embeds={[{ type: "image", url: "https://a.com/cat.png", image: { url: "https://a.com/cat.png" } }]}
      />,
    );
    const image = screen.getByRole("button", { name: "Imagen del link" });
    expect(image.querySelector("img")).toHaveAttribute("src", "https://a.com/cat.png");
  });

  it("sin embeds no dibuja nada", () => {
    const { container } = render(<MessageEmbeds embeds={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
