module CutOptimizerPlugin
  module GeometryExtractor
    extend self

    def extract_pieces_from_selection
      model = Sketchup.active_model
      selection = model.selection
      
      if selection.empty?
        return {error: "Por favor, seleccioná la geometría en SketchUp primero."}
      end
      
      pieces = []
      identity = model.edit_transform
      selected_groups = selection.to_a.select { |e| e.is_a?(Sketchup::Group) || e.is_a?(Sketchup::ComponentInstance) }

      selected_groups.each_with_index do |e, idx|
        furniture_ctx = build_furniture_context(e, idx + 1, identity)
        traverse(e, pieces, identity, furniture_ctx)
      end

      {pieces: pieces}
    end
    
    private

    def build_furniture_context(e, index, parent_trans)
      raw_name = e.name.to_s.strip
      if raw_name.empty? && e.is_a?(Sketchup::ComponentInstance) && e.respond_to?(:definition)
        def_name = e.definition.name.to_s.strip
        raw_name = def_name unless def_name =~ /^Group\d*#\d+$/i
      end
      furniture_name = raw_name.empty? ? "Mueble #{index}" : raw_name

      bounds = e.is_a?(Sketchup::Group) ? e.local_bounds : e.definition.bounds
      current_trans = parent_trans * e.transformation
      pt0 = bounds.corner(0).transform(current_trans)
      pt_x = bounds.corner(1).transform(current_trans)
      pt_y = bounds.corner(2).transform(current_trans)
      pt_z = bounds.corner(4).transform(current_trans)

      dx = (pt0.distance(pt_x).to_cm * 10).round
      dy = (pt0.distance(pt_y).to_cm * 10).round
      dz = (pt0.distance(pt_z).to_cm * 10).round

      {
        id: e.persistent_id,
        name: furniture_name,
        dims: "#{dx} × #{dy} × #{dz} mm",
        index: index
      }
    end
    
    def traverse(e, pieces, parent_trans, furniture_ctx)
      return unless e.is_a?(Sketchup::Group) || e.is_a?(Sketchup::ComponentInstance)
      
      current_trans = parent_trans * e.transformation
      sub_ents = e.is_a?(Sketchup::Group) ? e.entities : e.definition.entities
      has_sub = sub_ents.any? { |se| se.is_a?(Sketchup::Group) || se.is_a?(Sketchup::ComponentInstance) }
      
      if has_sub
        sub_ents.each do |se|
          traverse(se, pieces, current_trans, furniture_ctx)
        end
      else
        bounds = e.is_a?(Sketchup::Group) ? e.local_bounds : e.definition.bounds
        
        pt0 = bounds.corner(0)
        pt_x = bounds.corner(1)
        pt_y = bounds.corner(2)
        pt_z = bounds.corner(4)
        
        pt0.transform!(current_trans)
        pt_x.transform!(current_trans)
        pt_y.transform!(current_trans)
        pt_z.transform!(current_trans)
        
        dims = [pt0.distance(pt_x).to_cm, pt0.distance(pt_y).to_cm, pt0.distance(pt_z).to_cm].sort.reverse
        
        pieces << {
          id: e.persistent_id,
          name: (e.name.nil? || e.name.strip.empty?) ? "Pieza" : e.name,
          length: dims[0],
          width: dims[1],
          thickness: dims[2],
          found: e.get_attribute("CutOptimizer", "found", false) == true,
          furniture_id: furniture_ctx ? furniture_ctx[:id] : e.persistent_id,
          furniture_name: furniture_ctx ? furniture_ctx[:name] : "Mueble",
          furniture_dims: furniture_ctx ? furniture_ctx[:dims] : ""
        }
      end
    end
  end
end
