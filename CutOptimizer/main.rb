require 'json'

module CutOptimizerPlugin
  extend self

  ATTR_DICT = "CutOptimizer"
  FOUND_MAT_NAME = "CutOptimizer_Found"
  NONE_MAT_TOKEN = "__NONE__"

  def get_or_create_found_material(model)
    mat = model.materials[FOUND_MAT_NAME]
    unless mat
      mat = model.materials.add(FOUND_MAT_NAME)
      mat.color = Sketchup::Color.new(34, 197, 94)
    end
    mat
  end

  def paint_entity_found(ent, found_mat)
    return unless ent && ent.valid?
    if ent.get_attribute(ATTR_DICT, "orig_material").nil?
      orig_name = (ent.material && ent.material.name != FOUND_MAT_NAME) ? ent.material.name : NONE_MAT_TOKEN
      ent.set_attribute(ATTR_DICT, "orig_material", orig_name)
    end

    if ent.is_a?(Sketchup::Group)
      ent.entities.grep(Sketchup::Face).each do |face|
        next unless face.material
        if face.get_attribute(ATTR_DICT, "orig_face_material").nil?
          face.set_attribute(ATTR_DICT, "orig_face_material", face.material.name)
        end
        face.material = nil
      end
    end

    ent.material = found_mat
  end

  def restore_entity_material(model, ent)
    return unless ent && ent.valid?
    orig_name = ent.get_attribute(ATTR_DICT, "orig_material")
    unless orig_name.nil?
      ent.material = (orig_name == NONE_MAT_TOKEN) ? nil : model.materials[orig_name]
      ent.delete_attribute(ATTR_DICT, "orig_material")
    end

    if ent.is_a?(Sketchup::Group)
      ent.entities.grep(Sketchup::Face).each do |face|
        orig_face = face.get_attribute(ATTR_DICT, "orig_face_material")
        next if orig_face.nil?
        face.material = model.materials[orig_face]
        face.delete_attribute(ATTR_DICT, "orig_face_material")
      end
    end
  end

  def resolve_entities_by_ids(model, ids)
    Array(ids).map { |id| model.find_entity_by_persistent_id(id.to_i) }
              .select { |e| e && e.valid? && (e.is_a?(Sketchup::Group) || e.is_a?(Sketchup::ComponentInstance)) }
  end
  
  class CutOptimizerSelectionObserver < Sketchup::SelectionObserver
    def initialize(dialog)
      @dialog = dialog
    end
    def onSelectionBulkChange(selection)
      if selection.length == 1
        ent = selection.first
        if ent.is_a?(Sketchup::Group) || ent.is_a?(Sketchup::ComponentInstance)
          @dialog.execute_script("if(window.highlightFromSketchup) { window.highlightFromSketchup(#{ent.persistent_id}); }")
        end
      else
        @dialog.execute_script("if(window.clearHighlightFromSketchup) { window.clearHighlightFromSketchup(); }")
      end
    end
  end

  def show_dialog
    @dialog = UI::HtmlDialog.new(
      {
        :dialog_title => "Cut Optimizer",
        :preferences_key => "com.antigravity.cutoptimizer",
        :scrollable => true,
        :resizable => true,
        :width => 1100,
        :height => 900,
        :min_width => 800,
        :min_height => 600,
        :style => UI::HtmlDialog::STYLE_DIALOG
      })
    
    html_path = File.join(__dir__, 'ui', 'index.html')
    @dialog.set_file(html_path)
    
    @observer = CutOptimizerSelectionObserver.new(@dialog)
    Sketchup.active_model.selection.add_observer(@observer)
    
    @dialog.set_on_closed {
      Sketchup.active_model.selection.remove_observer(@observer) if @observer
    }

    @dialog.add_action_callback("highlightParts") { |action_context, part_ids_str|
      model = Sketchup.active_model
      model.selection.remove_observer(@observer) # Prevent loop
      model.selection.clear
      part_ids_str.to_s.split(',').each do |id|
        ent = model.find_entity_by_persistent_id(id.to_i)
        model.selection.add(ent) if ent
      end
      model.selection.add_observer(@observer)
    }

    @dialog.add_action_callback("clearHighlight") { |action_context|
      model = Sketchup.active_model
      model.selection.remove_observer(@observer)
      model.selection.clear
      model.selection.add_observer(@observer)
    }

    @dialog.add_action_callback("getSelection") { |action_context|
      begin
        result = CutOptimizerPlugin::GeometryExtractor.extract_pieces_from_selection
        
        # Intentar previsualización en imagen
        begin
          model = Sketchup.active_model
          view = model.active_view
          original_camera = view.camera.clone
          
          images_base64 = []
          require 'tmpdir'
          require 'base64'
          
          top_level_ents = model.selection.select { |e| e.is_a?(Sketchup::Group) || e.is_a?(Sketchup::ComponentInstance) }
          
          top_level_ents.first(10).each_with_index do |ent, idx|
            temp_img_path = File.join(Dir.tmpdir, "cutlist_preview_#{Time.now.to_i}_#{idx}.png")
            
            hidden_ents = []
            temp_group = nil
            begin
              # Ocultar el resto del modelo para la foto
              model.active_entities.each do |e|
                if e != ent && e.respond_to?(:hidden?) && !e.hidden?
                  e.hidden = true
                  hidden_ents << e
                end
              end
              
              # Añadir grupo para las cotas (dimensiones)
              temp_group = model.active_entities.add_group
              b = ent.bounds
              
              pt0 = b.corner(0)
              pt1 = b.corner(1)
              pt3 = b.corner(3)
              pt4 = b.corner(4)
              
              offset_dist = [b.width, b.height, b.depth].max * 0.05
              offset_dist = 2 if offset_dist < 2
              
              begin
                dims = []
                if pt0.distance(pt1) > 0
                  dims << temp_group.entities.add_dimension_linear(pt0, pt1, Geom::Vector3d.new(0, -offset_dist, 0))
                end
                if pt1.distance(pt3) > 0
                  dims << temp_group.entities.add_dimension_linear(pt1, pt3, Geom::Vector3d.new(offset_dist, 0, 0))
                end
                if pt0.distance(pt4) > 0
                  dims << temp_group.entities.add_dimension_linear(pt0, pt4, Geom::Vector3d.new(-offset_dist, 0, 0))
                end
                
                dims.each do |dim|
                  dim.material = "red" if dim.respond_to?(:material=)
                  dim.arrow_type = Sketchup::Dimension::ARROW_CLOSED if defined?(Sketchup::Dimension::ARROW_CLOSED)
                end
              rescue => dim_e
                puts "Error añadiendo cotas: #{dim_e.message}"
              end
              
              iso_camera = Sketchup::Camera.new(Geom::Point3d.new(100, -100, 100), Geom::Point3d.new(0, 0, 0), Geom::Vector3d.new(0, 0, 1))
              iso_camera.perspective = false
              view.camera = iso_camera
              
              view.zoom([ent, temp_group])
              view.write_image(temp_img_path, 800, 600, true)
              
            ensure
              # Restaurar cámara ANTES de borrar el grupo para que no queden referencias a entidades borradas
              view.camera = original_camera
              
              # Borrar cotas
              temp_group.erase! if temp_group && temp_group.valid?
              
              # Restaurar visibilidad original
              hidden_ents.each { |e| e.hidden = false if e.valid? }
            end
            
            if File.exist?(temp_img_path)
              image_base64 = Base64.encode64(File.read(temp_img_path)).gsub("\n", '')
              images_base64 << { id: ent.persistent_id, image: "data:image/png;base64,#{image_base64}" }
              File.delete(temp_img_path)
            end
          end
          
          result[:preview_images] = images_base64 unless images_base64.empty?
        rescue => img_e
          puts "No se pudo generar la imagen: #{img_e.message}"
        end

        json_str = result.to_json.gsub("'", "\\'")
        @dialog.execute_script("receivePieces(#{json_str})")
      rescue => e
        puts "Error en Cut Optimizer: #{e.message}"
        @dialog.execute_script("receivePieces({error: '#{e.message}'})")
      end
    }

    @dialog.add_action_callback("generateExplodedView") { |action_context, id_str|
      begin
        model = Sketchup.active_model
        view = model.active_view
        
        ent = model.find_entity_by_persistent_id(id_str.to_i)
        if ent && (ent.is_a?(Sketchup::Group) || ent.is_a?(Sketchup::ComponentInstance))
          
          original_camera = view.camera.clone
          
          temp_img_path = nil
          hidden_ents = []
          temp_ent = nil
          begin
            if ent.is_a?(Sketchup::Group)
              temp_ent = ent.copy
            else
              temp_ent = model.active_entities.add_instance(ent.definition, ent.transformation)
            end
            temp_ent.make_unique if temp_ent.respond_to?(:make_unique)
            
            # Ocultar el resto del modelo para la foto
            model.active_entities.each do |e|
              if e != temp_ent && e.respond_to?(:hidden?) && !e.hidden?
                e.hidden = true
                hidden_ents << e
              end
            end
            
            # Calcular centro local
            sub_ents = temp_ent.is_a?(Sketchup::Group) ? temp_ent.entities : temp_ent.definition.entities
            local_bounds = Geom::BoundingBox.new
            sub_ents.each { |e| local_bounds.add(e.bounds) if e.respond_to?(:bounds) }
            center = local_bounds.center
            
            factor = 0.6 # Factor de separación
            
            sub_ents.each do |part|
              if part.is_a?(Sketchup::Group) || part.is_a?(Sketchup::ComponentInstance)
                part_center = part.bounds.center
                vec = center.vector_to(part_center)
                if vec.valid? && vec.length > 0
                  vec.length = vec.length * factor
                  part.transform!(Geom::Transformation.translation(vec))
                end
              end
            end
            
            iso_camera = Sketchup::Camera.new(Geom::Point3d.new(100, -100, 100), Geom::Point3d.new(0, 0, 0), Geom::Vector3d.new(0, 0, 1))
            iso_camera.perspective = false
            view.camera = iso_camera
            view.zoom(temp_ent)
            
            require 'tmpdir'
            require 'base64'
            temp_img_path = File.join(Dir.tmpdir, "exploded_preview_#{Time.now.to_i}.png")
            view.write_image(temp_img_path, 800, 600, true)
            
          ensure
            view.camera = original_camera
            temp_ent.erase! if temp_ent && temp_ent.valid?
            hidden_ents.each { |e| e.hidden = false if e.valid? }
          end
          
          if temp_img_path && File.exist?(temp_img_path)
            img64 = Base64.encode64(File.read(temp_img_path)).gsub("\n", '')
            json_str = { id: ent.persistent_id, image: "data:image/png;base64,#{img64}" }.to_json.gsub("'", "\\'")
            @dialog.execute_script("receiveExplodedView(#{json_str})")
            File.delete(temp_img_path)
          end
        end
      rescue => e
        puts "Error generando despiece: #{e.message}"
      end
    }

    @dialog.add_action_callback("setPartsFound") { |action_context, payload_json|
      model = Sketchup.active_model
      begin
        data = JSON.parse(payload_json.to_s)
        ids = Array(data["ids"])
        found = data["found"] == true
        paint_3d = data["paint3d"] != false
        ents = resolve_entities_by_ids(model, ids)
        next if ents.empty?

        model.start_operation(found ? "Marcar corte encontrado" : "Desmarcar corte", true)
        found_mat = (found && paint_3d) ? get_or_create_found_material(model) : nil

        ents.each do |ent|
          ent.set_attribute(ATTR_DICT, "found", found)
          if found && paint_3d
            paint_entity_found(ent, found_mat)
          else
            restore_entity_material(model, ent)
          end
        end

        model.commit_operation
        model.active_view.invalidate
      rescue => e
        model.abort_operation
        puts "Error en setPartsFound: #{e.message}"
      end
    }

    @dialog.add_action_callback("syncFoundColors") { |action_context, payload_json|
      model = Sketchup.active_model
      begin
        data = JSON.parse(payload_json.to_s)
        ids = Array(data["ids"])
        paint_3d = data["paint3d"] == true
        ents = resolve_entities_by_ids(model, ids)
        next if ents.empty?

        model.start_operation(paint_3d ? "Pintar cortes encontrados" : "Restaurar colores originales", true)
        found_mat = paint_3d ? get_or_create_found_material(model) : nil

        ents.each do |ent|
          is_found = ent.get_attribute(ATTR_DICT, "found", false) == true
          if paint_3d && is_found
            paint_entity_found(ent, found_mat)
          else
            restore_entity_material(model, ent)
          end
        end

        model.commit_operation
        model.active_view.invalidate
      rescue => e
        model.abort_operation
        puts "Error en syncFoundColors: #{e.message}"
      end
    }

    @dialog.add_action_callback("resetFoundParts") { |action_context, payload_json|
      model = Sketchup.active_model
      begin
        data = JSON.parse(payload_json.to_s)
        ids = Array(data["ids"])
        ents = resolve_entities_by_ids(model, ids)
        next if ents.empty?

        model.start_operation("Reiniciar cortes encontrados", true)
        ents.each do |ent|
          ent.delete_attribute(ATTR_DICT, "found")
          restore_entity_material(model, ent)
        end

        model.commit_operation
        model.active_view.invalidate
      rescue => e
        model.abort_operation
        puts "Error en resetFoundParts: #{e.message}"
      end
    }

    @dialog.add_action_callback("exportCSV") { |action_context, payload_json|
      begin
        data = JSON.parse(payload_json.to_s)
        csv_content = data["csv"].to_s
        default_name = (data["filename"] || "cortes_maderera.csv").to_s
        save_path = UI.savepanel("Exportar CSV para Maderera", nil, default_name)
        if save_path
          save_path += ".csv" unless save_path.downcase.end_with?(".csv")
          File.write(save_path, csv_content, mode: "w:UTF-8")
          @dialog.execute_script("if(window.onCsvExportSaved) { window.onCsvExportSaved(#{save_path.to_json}); }")
        end
      rescue => e
        puts "Error exportando CSV: #{e.message}"
        UI.messagebox("Error al exportar CSV: #{e.message}")
      end
    }
    
    @dialog.show
  end
end
