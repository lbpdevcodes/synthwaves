# Writes Marcel's tables (the gem Active Storage names upload types with) as JSON for src/storage/marcel.ts.
# Run from the Rails checkout, whose Gemfile.lock pins the Marcel Rails used:
#   cd ../synthwaves && bundle exec ruby ../synthwaves-api/scripts/marcel-tables.rb > ../synthwaves-api/src/storage/marcel-tables.json
require "marcel"
require "json"

# A magic value is bytes: each byte becomes the character with its code, so JSON carries it as text.
latin1 = ->(bytes) { bytes&.bytes&.pack("U*") }
window = 0
matches = lambda do |list|
  list.map do |offset, value, children|
    first, last = Range === offset ? [offset.begin, offset.end] : [offset, nil]
    window = [window, (last || first) + (value&.bytesize || 0)].max
    [first, last, latin1.(value), children && matches.(children)].then { |m| m.last ? m : m[0, 3] }
  end
end

puts JSON.generate(
  version: Gem.loaded_specs["marcel"].version.to_s,
  window: 0,
  magic: Marcel::MAGIC.map { |type, list| [type, matches.(list)] },
  extensions: Marcel::EXTENSIONS,
  parents: Marcel::TYPE_PARENTS
).sub('"window":0', %("window":#{window}))
