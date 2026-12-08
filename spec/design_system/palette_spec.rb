require "rails_helper"

# The app has one palette, and each color has one job (CLAUDE.md, Theming):
# primary marks where you are or the main action, interactive marks what you
# can act on, success / warning / red say how something went, and copy is
# white or gray. These examples keep templates, components, scripts and
# stylesheets on those role tokens, so the rainbow can't creep back in.
RSpec.describe "Design system palette" do
  let(:retired_names) { /\b(?:neon-(?:pink|cyan|purple)|laser-green|sunset-orange|shadow-neon|slate-\d{2,3}|data-theme)\b/ }
  let(:raw_hues) { /\b(?:text|bg|border(?:-[xytblr])?|ring|outline|from|via|to|accent|fill|stroke|divide|placeholder|decoration|caret)-(?:blue|pink|purple|indigo|cyan|teal|green|emerald|yellow|amber|orange|violet|fuchsia|rose|sky|lime)-\d{2,3}\b/ }
  let(:pastel_fill) { /\bbg-(?:primary|success|warning|interactive|sunset-gradient)(?![\w-])/ }
  let(:sunset_text_homes) { %w[app/components/logo/component.html.erb app/views/static/landing/show.html.erb app/assets/tailwind/application.css] }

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

  it "uses no retired color names" do
    expect_no_offenders { |_path, line| line.match?(retired_names) }
  end

  it "uses no raw Tailwind hues" do
    expect_no_offenders { |_path, line| line.match?(raw_hues) }
  end

  it "puts no white label on a pastel fill, where it reads under 4.5:1" do
    expect_no_offenders do |_path, line|
      line.scan(/"[^"]*"|'[^']*'/).any? { |classes| classes.match?(pastel_fill) && classes.match?(/(?<![:\w-])text-white(?![\w-])/) }
    end
  end

  it "puts no red-400 label on a gray-700 or gray-600 fill, where it reads under 4.5:1" do
    expect_no_offenders do |_path, line|
      line.scan(/"[^"]*"|'[^']*'/).any? { |classes| classes.match?(/(?<![:\w-])text-red-400(?![\w-])/) && classes.match?(/\bbg-gray-[67]00\b/) }
    end
  end

  it "keeps the sunset gradient text to the logo and the landing headline" do
    expect_no_offenders { |path, line| line.match?(/\btext-sunset(?![\w-])/) && !sunset_text_homes.include?(path) }
  end
end
