require "rails_helper"

# Templates, components, scripts and stylesheets name color roles, never
# colors, so a new scheme is an edit to app/assets/tailwind/scheme.css alone
# (CLAUDE.md, Design System). These rules hold whatever the scheme looks like.
RSpec.describe "Design system palette" do
  let(:scheme) { DesignSystem::SchemeTokens.load }
  let(:color_prefixes) { "(?:text|bg|border(?:-[xytblr])?|ring(?:-offset)?|outline|from|via|to|accent|fill|stroke|divide|placeholder|decoration|caret|shadow|drop-shadow)" }
  let(:tailwind_hues) { "(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d{2,3}|white|black" }
  let(:tailwind_color) { /(?<![\w-])#{color_prefixes}-(?:#{tailwind_hues})(?![\w-])/ }
  let(:color_literal) { /(?<![\w&])#\h{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\(/ }
  let(:retired_names) { /\b(?:neon-(?:pink|cyan|purple)|laser-green|sunset-orange|shadow-neon|data-theme|sky-wash|sky-hero)\b/ }

  # The scheme, and the page head's copy of its chrome color
  let(:holds_values) { %w[app/assets/tailwind/scheme.css app/helpers/brand_helper.rb] }

  # [path, line number, line] for every line of app source, of the scaffold
  # templates that generate it and of public/'s pages (a stock error page
  # there would shadow the scheme's), minus compiled CSS and the admin
  # engine's views, which don't load the app stylesheet.
  let(:source_lines) do
    Dir.glob(["app/**/*.{erb,rb,js,css}", "lib/templates/**/*.tt", "public/*.html"], base: Rails.root).sort.reject { |path| path.match?(%r{\Aapp/(assets/builds|views/madmin)/}) }.flat_map do |path|
      File.readlines(Rails.root.join(path)).each_with_index.map { |line, index| [path, index + 1, line] }
    end
  end

  def expect_no_offenders(&match)
    offenders = source_lines.filter_map { |path, number, line| "#{path}:#{number}: #{line.strip}" if match.call(path, line) }
    expect(offenders).to be_empty, "#{offenders.size} offending lines:\n#{offenders.join("\n")}"
  end

  # Each quoted class list on a line. An interpolation's branches
  # ("#{on ? 'bg-primary text-on-primary' : 'text-muted'}") are lists of
  # their own, apart from the classes around them.
  def class_lists(line)
    line.scan(/"[^"]*"|'[^']*'|`[^`]*`/).flat_map do |list|
      [list.gsub(/#\{[^}]*\}/, " "), *list.scan(/#\{([^}]*)\}/).flatten.flat_map { class_lists(it) }]
    end
  end

  it "names no Tailwind color, white or black: the scheme's roles are the only colors" do
    expect_no_offenders { |_path, line| line.match?(tailwind_color) }
  end

  it "writes no color value outside the scheme" do
    expect_no_offenders do |path, line|
      !holds_values.include?(path) && line.match?(color_literal)
    end
  end

  it "labels each fill with its own on- role" do
    fills = scheme.color_roles.filter_map { it.delete_prefix("on-") if it.start_with?("on-") }
    text_roles = scheme.color_roles.join("|")

    expect_no_offenders do |_path, line|
      class_lists(line).any? do |classes|
        fill = fills.find { |name| classes.match?(/(?<![:\w-])bg-#{name}(?![\w\/-])/) }
        fill && classes.scan(/(?<![:\w-])text-(#{text_roles})(?![\w-])/).flatten.any? { it != "on-#{fill}" }
      end
    end
  end

  it "sets no copy in a fill-only role (primary, decor): marks and text in primary are primary-strong" do
    expect_no_offenders { |_path, line| line.match?(/(?<![\w-])text-(?:primary|decor-\d)(?![\w-])/) }
  end

  it "paints the brand gradient and glow only on the wordmark: Logo::Component, and the utility that defines it" do
    home = ["app/components/logo/", "app/assets/tailwind/application.css"]
    expect_no_offenders { |path, line| line.match?(/(?<![\w-])brand-wordmark(?![\w-])/) && !path.start_with?(*home) }
  end

  it "uses no retired color or theme names" do
    expect_no_offenders { |_path, line| line.match?(retired_names) }
  end
end
