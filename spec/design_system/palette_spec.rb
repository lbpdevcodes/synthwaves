require "rails_helper"

# The app wears one bright palette, Vice City in daylight, and each color has
# one job (CLAUDE.md, Design System). Neutrals have names (ink, muted, faint,
# surface, raised, line); sky, flamingo, blush and lavender are fills, never
# text, and ocean is text only on white. These examples keep templates, components,
# scripts and stylesheets on those tokens, so the night look can't creep back.
RSpec.describe "Design system palette" do
  let(:retired_names) { /\b(?:neon-(?:pink|cyan|purple)|laser-green|sunset-orange|shadow-neon|slate-\d{2,3}|data-theme)\b/ }
  let(:night_devices) { /(?<![\w-])(?:glow-(?:primary|interactive|gradient)|text-sunset|bg-sunset-gradient|scanlines|synthwave-bg|crt-screen|retro-grid|fullscreen-np-bg|album-art-glow)(?![\w-])/ }
  let(:raw_hues) { /\b(?:text|bg|border(?:-[xytblr])?|ring|outline|from|via|to|accent|fill|stroke|divide|placeholder|decoration|caret)-(?:blue|pink|purple|indigo|cyan|teal|green|emerald|yellow|amber|orange|violet|fuchsia|rose|sky|lime)-\d{2,3}\b/ }
  let(:fill_as_text) { /(?<![\w-])text-(?:sky|flamingo|blush|lavender|primary)(?![\w-])/ }
  let(:light_fill) { /(?<![:\w-])bg-(?:primary(?:-hover)?|flamingo|sky|blush|lavender|surface|raised(?:-strong)?|canvas)(?![\w-])/ }
  let(:dark_fill) { /(?<![:\w-])bg-(?:interactive|ocean|success|warning|primary-strong|red-[6-9]00)(?![\w-])/ }

  # [path, line number, line] for every line of app source, minus compiled
  # CSS and the admin engine's views, which don't load the app stylesheet.
  let(:source_lines) do
    Dir.glob("app/**/*.{erb,rb,js,css}", base: Rails.root).sort.reject { |path| path.match?(%r{\Aapp/(assets/builds|views/madmin)/}) }.flat_map do |path|
      File.readlines(Rails.root.join(path)).each_with_index.map { |line, index| [path, index + 1, line] }
    end
  end

  def expect_no_offenders(&match)
    offenders = source_lines.filter_map { |path, number, line| "#{path}:#{number}: #{line.strip}" if match.call(path, line) }
    expect(offenders).to be_empty, "#{offenders.size} offending lines:\n#{offenders.join("\n")}"
  end

  def class_lists(line) = line.scan(/"[^"]*"|'[^']*'|`[^`]*`/)

  it "uses no gray: every neutral has a named job" do
    expect_no_offenders { |_path, line| line.match?(/\bgray-\d{2,3}\b/) }
  end

  it "uses none of the night look's devices" do
    expect_no_offenders { |_path, line| line.match?(night_devices) }
  end

  it "uses no retired color names" do
    expect_no_offenders { |_path, line| line.match?(retired_names) }
  end

  it "uses no raw Tailwind hues" do
    expect_no_offenders { |_path, line| line.match?(raw_hues) }
  end

  it "sets no copy in a palette fill color, which reads under 4.5:1 on white" do
    expect_no_offenders { |_path, line| line.match?(fill_as_text) }
  end

  it "puts no white label on a light fill" do
    expect_no_offenders do |_path, line|
      class_lists(line).any? { |classes| classes.match?(light_fill) && classes.match?(/(?<![:\w-])text-white(?![\w-])/) }
    end
  end

  it "puts no ink label on a dark fill (ocean, success, warning, primary-strong, red), which takes white" do
    expect_no_offenders do |_path, line|
      class_lists(line).any? { |classes| classes.match?(dark_fill) && classes.match?(/(?<![:\w-])text-ink(?![\w-])/) }
    end
  end

  it "draws no white focus ring or outline, which vanishes on the light grounds" do
    expect_no_offenders { |_path, line| line.match?(/(?<![\w-])(?:outline|ring)-white(?![\w-])/) }
  end
end
